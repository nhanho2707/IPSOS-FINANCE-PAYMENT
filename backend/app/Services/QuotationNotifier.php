<?php

namespace App\Services;

use App\Models\Notification;
use App\Models\Quotation;
use App\Models\QuotationEvent;
use App\Models\User;
use Illuminate\Support\Collection;

/**
 * Tells the people on a project about each recorded quotation event (called by QuotationEvent itself).
 * To announce another action, add it to MESSAGES and to nav.notifications.types in the frontend.
 */
class QuotationNotifier
{
    // The English text is only shown when the page does not know the type.
    private const MESSAGES = [
        'submitted' => 'submitted quotation v%d',
        'fm_confirmed' => 'confirmed the review of quotation v%d',
        'approved' => 'approved quotation v%d',
        'withdrawn' => 'withdrew quotation v%d',
        'deleted' => 'deleted quotation v%d',
        'feedback_added' => 'gave feedback on quotation v%d',
        'feedback_answered' => 'answered feedback on quotation v%d',
    ];

    // Comments come in series, one per section: they add up in one notification until it is read.
    private const ADDS_UP = ['feedback_added', 'feedback_answered'];

    public function notify(QuotationEvent $event): void
    {
        if (!isset(self::MESSAGES[$event->action])) {
            return;
        }

        $quotation = $event->quotation;
        $project = $event->project;
        $path = "/project-management/projects/{$project->id}/quotation";
        $actor = $event->user?->name;

        $values = [
            'project_id' => $project->id,
            'created_by' => $event->user_id,
            'type' => "quotation_{$event->action}",
            'url' => $event->action === 'deleted' ? $path : "{$path}?version={$event->quotation_id}",
        ];
        $content = [
            'message' => trim("{$actor} " . sprintf(self::MESSAGES[$event->action], $event->version) . " · {$project->internal_code} {$project->project_name}"),
            'data' => array_filter([
                'actor' => $actor,
                'version' => $event->version,
                'internal_code' => $project->internal_code,
                'project_name' => $project->project_name,
                'section' => $this->sectionLabel($quotation, $event->data['section'] ?? null),
                'note' => $event->note,
            ], fn ($value) => $value !== null),
        ];

        foreach ($this->recipients($event, $quotation) as $userId) {
            $unread = in_array($event->action, self::ADDS_UP, true)
                ? Notification::where($values + ['user_id' => $userId])->unread()->latest('id')->first()
                : null;

            if ($unread) {
                $content['data']['count'] = ($unread->data['count'] ?? 1) + 1;
                $unread->forceFill($content + ['created_at' => now()])->save();
                unset($content['data']['count']);
            } else {
                Notification::create($values + $content + ['user_id' => $userId]);
            }
        }
    }

    /**
     * Everyone who can open the quotation, except whoever did it. A deleted version was a draft, which only
     * the roles that edit quotations could see.
     *
     * @return Collection<int, int>
     */
    private function recipients(QuotationEvent $event, ?Quotation $quotation): Collection
    {
        $roles = $event->action === 'deleted'
            ? QuotationWorkflow::EDITOR_ROLES
            : [...QuotationWorkflow::EDITOR_ROLES, ...QuotationWorkflow::REVIEWER_ROLES];
        $members = $event->project->projectPermissions()->pluck('users.id');

        return User::query()
            ->where('is_active', true)
            ->whereKeyNot($event->user_id)
            ->whereHas('userDetails.role', fn ($role) => $role->whereIn('name', $roles))
            ->where(fn ($query) => $query
                ->whereIn('id', $members)
                // Admins reach every project, so one can create a version without being assigned to it.
                ->orWhere(fn ($admin) => $admin
                    ->whereKey($quotation?->created_user_id)
                    ->whereHas('userDetails.role', fn ($role) => $role->where('name', 'Admin'))))
            ->pluck('id');
    }

    private function sectionLabel(?Quotation $quotation, ?string $section): ?string
    {
        if ($section === null) {
            return null;
        }

        $field = collect($quotation?->schema_snapshot ?? [])->firstWhere('name', $section);

        return $field ? (trim(str_replace('(*)', '', $field['label'])) ?: $section) : $section;
    }
}
