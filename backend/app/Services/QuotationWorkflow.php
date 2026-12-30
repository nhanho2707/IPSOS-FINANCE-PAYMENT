<?php

namespace App\Services;

use App\Exceptions\QuotationException;
use App\Models\Project;
use App\Models\Quotation;
use App\Models\QuotationFeedback;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * The only place that moves a quotation from one status to the next. A new step is a new entry in STEPS
 * (plus its own condition, if it has one); each step locks the row, checks it and records an event,
 * which also tells the people on the project (QuotationNotifier).
 *
 * A version in the wrong status answers 409, not 403: the frontend sends every 403 to its "no permission" page.
 */
class QuotationWorkflow
{
    public const EDITOR_ROLES = ['Admin', 'Researcher'];
    public const REVIEWER_ROLES = ['Field Manager'];

    // Shared with the project settings, with the event a change there leaves in the history.
    private const IDENTITY_EVENTS = ['internal_code' => 'code_changed', 'project_name' => 'name_changed'];

    private const STEPS = [
        'submit' => [
            'event' => 'submitted',
            'roles' => self::EDITOR_ROLES,
            'moves' => [
                Quotation::STATUS_DRAFT => Quotation::STATUS_SUBMITTED,
                Quotation::STATUS_REJECTED => Quotation::STATUS_SUBMITTED,
            ],
            'refusal' => 'Only a draft can be submitted.',
        ],
        'confirm_fm' => [
            'event' => 'fm_confirmed',
            'roles' => self::REVIEWER_ROLES,
            'moves' => [Quotation::STATUS_SUBMITTED => Quotation::STATUS_FM_CONFIRMED],
            'refusal' => 'Only submitted quotations can be confirmed by FM.',
        ],
        'approve' => [
            'event' => 'approved',
            'roles' => self::EDITOR_ROLES,
            'moves' => [Quotation::STATUS_FM_CONFIRMED => Quotation::STATUS_APPROVED],
            'refusal' => 'Only FM-confirmed quotations can be approved.',
        ],
        // One step back at a time: a confirmed version needs the Field Manager to review it again.
        'withdraw' => [
            'event' => 'withdrawn',
            'roles' => self::EDITOR_ROLES,
            'moves' => [
                Quotation::STATUS_SUBMITTED => Quotation::STATUS_DRAFT,
                Quotation::STATUS_FM_CONFIRMED => Quotation::STATUS_SUBMITTED,
            ],
            'refusal' => 'Only submitted or FM-confirmed quotations can be withdrawn.',
        ],
    ];

    public function __construct(private readonly QuotationTemplateService $template)
    {
    }

    public function find(int $projectId, int $quotationId): Quotation
    {
        return $this->inProject(Quotation::query(), $projectId, $quotationId);
    }

    public function create(int $projectId, array $data, User $user): Quotation
    {
        $this->requireRole($user, self::EDITOR_ROLES);

        $project = Project::findOrFail($projectId);

        return Quotation::startVersion($project, $data ?: $this->initialData($project), $user->id);
    }

    public function saveDraft(int $projectId, int $quotationId, array $data, User $user): Quotation
    {
        $this->requireRole($user, self::EDITOR_ROLES);

        return $this->locked($projectId, $quotationId, function (Quotation $quotation) use ($data, $user) {
            if (!$quotation->isEditable()) {
                throw new QuotationException('Cannot edit this quotation.', 409);
            }

            $quotation->data = $data;
            $this->requireFreeProjectIdentity($quotation);
            $quotation->updated_user_id = $user->id;
            $quotation->save();

            return $quotation;
        });
    }

    public function copy(int $projectId, int $quotationId, User $user): Quotation
    {
        $this->requireRole($user, self::EDITOR_ROLES);

        $source = $this->find($projectId, $quotationId);

        return Quotation::startVersion($source->project, $source->currentData(), $user->id, $source);
    }

    public function submit(int $projectId, int $quotationId, User $user): Quotation
    {
        return $this->step('submit', $projectId, $quotationId, $user, null, function (Quotation $quotation) use ($user) {
            $this->requireOwner($quotation, $user, 'You are not allowed to submit this version.');

            if ($quotation->project->projectPermissions()->count() <= 1) {
                throw new QuotationException('Project must have at least one assigned user before submit.', 422);
            }

            $missing = $this->template->missingRequired($quotation);

            if ($missing) {
                throw new QuotationException('Fill in the required fields before submitting: ' . implode(', ', $missing) . '.', 422, ['missing' => $missing]);
            }

            $this->requireFreeProjectIdentity($quotation);

            return [
                'schema_snapshot' => $this->template->forVersion($quotation),
                'submitted_user_id' => $user->id,
                'submitted_at' => now(),
            ];
        });
    }

    public function confirmFm(int $projectId, int $quotationId, User $user): Quotation
    {
        return $this->step('confirm_fm', $projectId, $quotationId, $user, null, function (Quotation $quotation) use ($user) {
            if ($quotation->sectionsAwaitingResponse()->isNotEmpty()) {
                throw new QuotationException('Còn feedback chưa được xử lý. Researcher phải resolve hoặc reject tất cả feedback trước khi FM confirm.', 422);
            }

            return ['fm_confirmed_user_id' => $user->id, 'fm_confirmed_at' => now()];
        });
    }

    public function approve(int $projectId, int $quotationId, User $user): Quotation
    {
        return $this->step('approve', $projectId, $quotationId, $user, null, function (Quotation $quotation) use ($user) {
            if ($quotation->created_user_id === $user->id) {
                throw new QuotationException('You created this version, so someone else has to approve it.', 403);
            }

            $this->requireFreeProjectIdentity($quotation);
            $this->applyToProject($quotation);

            return ['approved_user_id' => $user->id, 'approved_at' => now()];
        });
    }

    public function withdraw(int $projectId, int $quotationId, User $user, ?string $reason = null): Quotation
    {
        return $this->step('withdraw', $projectId, $quotationId, $user, $reason, fn (Quotation $quotation) => [
            'fm_confirmed_user_id' => null,
            'fm_confirmed_at' => null,
        ]);
    }

    public function delete(int $projectId, int $quotationId, User $user): int
    {
        $this->requireRole($user, self::EDITOR_ROLES);

        return $this->locked($projectId, $quotationId, function (Quotation $quotation) use ($user) {
            if ($quotation->status !== Quotation::STATUS_DRAFT) {
                throw new QuotationException('Only draft version can be deleted.', 409);
            }

            $this->requireOwner($quotation, $user, 'You are not allowed to delete this version.');

            $project = $quotation->project;
            $quotation->recordEvent('deleted', $user->id, ['from_status' => $quotation->status]);
            $quotation->delete();

            // A project always has a version to work on.
            if ($project->quotations()->doesntExist()) {
                Quotation::startVersion($project, $this->initialData($project), $user->id);
            }

            return $quotation->version;
        });
    }

    public function addFeedback(int $projectId, int $quotationId, User $user, string $section, string $content): Quotation
    {
        $this->requireRole($user, self::REVIEWER_ROLES);

        return $this->locked($projectId, $quotationId, function (Quotation $quotation) use ($user, $section, $content) {
            if ($quotation->status !== Quotation::STATUS_SUBMITTED) {
                throw new QuotationException('Feedback chỉ được phép khi quotation đang ở trạng thái submitted.', 409);
            }

            return $this->comment($quotation, $user, QuotationFeedback::TYPE_FEEDBACK, $section, $content);
        });
    }

    public function respond(int $projectId, int $quotationId, User $user, string $section, string $status, ?string $content): Quotation
    {
        $this->requireRole($user, self::EDITOR_ROLES);

        return $this->locked($projectId, $quotationId, function (Quotation $quotation) use ($user, $section, $status, $content) {
            if ($quotation->status !== Quotation::STATUS_SUBMITTED) {
                throw new QuotationException('Phản hồi feedback chỉ được phép khi quotation đang ở trạng thái submitted.', 409);
            }

            if ($quotation->feedbackEntries()->where('section', $section)->doesntExist()) {
                throw new QuotationException('No feedback thread found for this section.', 404);
            }

            return $this->comment($quotation, $user, QuotationFeedback::TYPE_RESPONSE, $section, $content, $status);
        });
    }

    public function saveOperations(int $projectId, int $quotationId, User $user, array $data): Quotation
    {
        $this->requireRole($user, self::REVIEWER_ROLES);

        return $this->locked($projectId, $quotationId, function (Quotation $quotation) use ($user, $data) {
            if ($quotation->status === Quotation::STATUS_APPROVED) {
                throw new QuotationException('This version is approved, so its operations and costs are locked. Create a new version to change them.', 409);
            }

            if ($quotation->operations) {
                $quotation->operations->update(['data' => $data, 'updated_user_id' => $user->id]);
            } else {
                $quotation->operations()->create(['data' => $data, 'status' => 'draft', 'created_user_id' => $user->id]);
            }

            return $quotation->load('operations');
        });
    }

    /**
     * The code or the name was changed in the project settings: the versions that are not approved yet take it over,
     * otherwise approving one of them would bring the old one back. A field that stays the same is left alone, as a
     * draft may propose another value. Call it in the transaction that changes the project, before the change.
     *
     * @param array{internal_code: string, project_name: string} $identity
     */
    public function followProjectIdentity(Project $project, array $identity, User $user): void
    {
        $changed = array_filter(
            array_intersect_key(self::IDENTITY_EVENTS, $identity),
            fn (string $field) => $project->$field !== $identity[$field],
            ARRAY_FILTER_USE_KEY
        );

        if (!$changed) {
            return;
        }

        $open = $project->quotations()->where('status', '!=', Quotation::STATUS_APPROVED)->lockForUpdate()->get();

        foreach ($open as $quotation) {
            foreach ($changed as $field => $event) {
                $data = $quotation->data ?? [];
                $from = QuotationTemplateService::sectionValue($data, 'project_information', $field);

                if ($from === $identity[$field]) {
                    continue;
                }

                $quotation->update(['data' => QuotationTemplateService::withSectionValue($data, 'project_information', $field, $identity[$field])]);
                $quotation->recordEvent($event, $user->id, ['data' => ['from' => $from, 'to' => $identity[$field]]]);
            }
        }
    }

    private function step(string $name, int $projectId, int $quotationId, User $user, ?string $note, \Closure $prepare): Quotation
    {
        $step = self::STEPS[$name];

        $this->requireRole($user, $step['roles']);

        return $this->locked($projectId, $quotationId, function (Quotation $quotation) use ($step, $user, $note, $prepare) {
            $from = $quotation->status;
            $to = $step['moves'][$from] ?? throw new QuotationException($step['refusal'], 409);

            $quotation->update($prepare($quotation) + ['status' => $to]);
            $quotation->recordEvent($step['event'], $user->id, ['from_status' => $from, 'to_status' => $to, 'note' => $note]);

            return $quotation;
        });
    }

    /**
     * Two people acting on the same version take turns, and the second one sees what the first one did.
     */
    private function locked(int $projectId, int $quotationId, \Closure $action): mixed
    {
        return DB::transaction(fn () => $action($this->inProject(Quotation::query()->lockForUpdate(), $projectId, $quotationId)));
    }

    private function inProject($query, int $projectId, int $quotationId): Quotation
    {
        return $query->where('project_id', $projectId)->whereKey($quotationId)->first()
            ?? throw new QuotationException('Quotation not found.', 404);
    }

    private function requireRole(User $user, array $roles): void
    {
        if (!$user->userDetails?->hasAnyRole($roles)) {
            throw new QuotationException('Your role is not allowed to do this. Allowed: ' . implode(', ', $roles) . '.', 403);
        }
    }

    private function requireOwner(Quotation $quotation, User $user, string $message): void
    {
        if ($quotation->created_user_id !== $user->id && !$user->userDetails?->hasAnyRole(['Admin'])) {
            throw new QuotationException($message, 403);
        }
    }

    private function comment(Quotation $quotation, User $user, string $type, string $section, ?string $content, ?string $status = null): Quotation
    {
        $feedback = $quotation->feedbackEntries()->create([
            'section' => $section,
            'type' => $type,
            'status' => $status,
            'content' => $content,
            'user_id' => $user->id,
            'user_name' => $user->name,
        ]);

        $quotation->recordEvent($type === QuotationFeedback::TYPE_FEEDBACK ? 'feedback_added' : 'feedback_answered', $user->id, [
            'note' => $content === null ? null : Str::limit($content, 200),
            'data' => array_filter(['section' => $section, 'feedback_id' => $feedback->id, 'status' => $status]),
        ]);

        return $quotation;
    }

    /**
     * The project identity and field set-up written in a quotation.
     *
     * @return array<string, string>
     */
    private function projectValues(Quotation $quotation): array
    {
        $data = $quotation->data ?? [];

        $values = [
            'internal_code' => QuotationTemplateService::sectionValue($data, 'project_information', 'internal_code'),
            'project_name' => QuotationTemplateService::sectionValue($data, 'project_information', 'project_name'),
            'platform' => QuotationTemplateService::sectionValue($data, 'fieldwork_design', 'platform'),
            'project_objectives' => QuotationTemplateService::sectionValue($data, 'target_group', 'project_objectives'),
        ];

        $values = array_filter($values, fn ($value) => is_string($value) && trim($value) !== '');

        if (isset($values['project_name'])) {
            $values['project_name'] = mb_strtoupper($values['project_name']);
        }

        $values = array_map('trim', $values);

        // Written in capitals the name is still the same one; the project keeps the spelling from its settings.
        if (mb_strtolower($values['project_name'] ?? '') === mb_strtolower($quotation->project->project_name)) {
            $values['project_name'] = $quotation->project->project_name;
        }

        return $values;
    }

    private function requireFreeProjectIdentity(Quotation $quotation): void
    {
        $values = $this->projectValues($quotation);

        if (!isset($values['internal_code'], $values['project_name'])) {
            return;
        }

        $taken = Project::where('internal_code', $values['internal_code'])
            ->where('project_name', $values['project_name'])
            ->where('id', '!=', $quotation->project_id)
            ->exists();

        if ($taken) {
            throw new QuotationException('Project Name and Internal Code already exist.', 422);
        }
    }

    /**
     * Survey links identify a project by its code and name, so a draft must not rename a running project.
     */
    private function applyToProject(Quotation $quotation): void
    {
        $values = $this->projectValues($quotation);
        $project = $quotation->project;

        $project->update(array_intersect_key($values, array_flip(['internal_code', 'project_name'])));

        $details = array_intersect_key($values, array_flip(['platform', 'project_objectives']));

        if ($details) {
            $project->projectDetails()->update($details);
        }
    }

    private function initialData(Project $project): array
    {
        $details = $project->projectDetails;

        return [
            'internal_code' => $project->internal_code,
            'project_name' => $project->project_name,
            'project_types' => $project->projectTypes()->get()
                ->map(fn ($type) => ['label' => $type->name, 'value' => $type->id])
                ->all(),
            'platform' => $details?->platform,
            'planned_field_start' => $details?->planned_field_start,
            'planned_field_end' => $details?->planned_field_end,
        ];
    }
}
