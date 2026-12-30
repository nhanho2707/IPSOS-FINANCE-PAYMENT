<?php

namespace App\Services;

use App\Mail\RespondentGiftMail;
use App\Models\Employee;
use App\Models\Project;
use App\Models\ProjectRespondent;
use App\Models\Province;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

/**
 * Stores the respondents of an import file (rows as cleaned by ImportProjectRespondentsRequest).
 */
class OfflineRespondentImportService
{
    // Stands in for an empty Shell_ChainID; no interview link has it, so surveys never match these respondents.
    public const AUTO_CHAIN = 'GIFT';

    private array $provinceIds = [];
    private array $employeeIds = [];

    public function __construct(private readonly ProjectRespondentTokenService $tokens)
    {
    }

    /**
     * @return list<array{row: int, type: string, respondent_id: ?string}>
     */
    public function errors(Project $project, array $rows): array
    {
        $existingIds = [];
        $existingPhones = [];

        foreach ($project->projectRespondents()->toBase()->get(['respondent_id', 'respondent_phone_number', 'phone_number']) as $known) {
            $existingIds[$known->respondent_id] = true;
            $existingPhones[$known->respondent_phone_number] = true;
            $existingPhones[$known->phone_number] = true;
        }

        $errors = [];
        $idsInFile = [];
        $phonesInFile = [];

        foreach (array_values($rows) as $index => $row) {
            $id = $row['instance_id'] === null ? null : ($row['shell_chainid'] ?? self::AUTO_CHAIN) . '-' . $row['instance_id'];
            $types = [];

            if ($id !== null) {
                if (isset($idsInFile[$id])) $types[] = 'DUPLICATE_IN_FILE';
                if (isset($existingIds[$id])) $types[] = 'DUPLICATE';
                $idsInFile[$id] = true;
            }

            // Both columns usually hold the same number for one respondent, so only another row reusing it is a duplicate.
            $phones = array_unique(array_filter([$row['respondent_phone_number'], $row['phone_number']]));

            if (array_intersect_key(array_flip($phones), $phonesInFile)) $types[] = 'DUPLICATE_PHONE_NUMBER_IN_FILE';
            if (array_intersect_key(array_flip($phones), $existingPhones)) $types[] = 'DUPLICATE_PHONE_NUMBER';
            $phonesInFile += array_flip($phones);

            if ($row['province_name'] !== null && $this->provinceId($row['province_name']) === null) $types[] = 'PROVINCE_NOT_FOUND';
            if ($row['employee_id'] !== null && $this->employeeId($row['employee_id']) === null) $types[] = 'EMPLOYEE_NOT_FOUND';

            // The price table is per province, and these gifts are live only with field codes.
            if ($row['gift_amount'] === null && in_array(null, [$row['province_name'], $row['employee_id'], $row['location_id']], true)) {
                $types[] = 'PRICE_LEVEL_NEEDS_FIELD_CODES';
            }

            array_push($types, ...$this->deliveryProblems($row));

            foreach ($types as $type) {
                $errors[] = ['row' => $index + 2, 'type' => $type, 'respondent_id' => $id];
            }
        }

        return $errors;
    }

    /**
     * Changes a respondent whose gift was not sent yet; the caller has checked the row and holds the gift lock.
     *
     * @param array{phone_number: string, gift_amount: int, channel: string, delivery_method: string, email: ?string, note: ?string} $row
     * @return list<string> the problems, when nothing was changed
     */
    public function update(ProjectRespondent $respondent, array $row, User $user): array
    {
        $problems = $this->deliveryProblems($row);
        $phoneTaken = ProjectRespondent::where('project_id', $respondent->project_id)
            ->whereKeyNot($respondent->id)
            ->where(fn ($query) => $query->where('phone_number', $row['phone_number'])->orWhere('respondent_phone_number', $row['phone_number']))
            ->exists();

        if ($phoneTaken) $problems[] = 'DUPLICATE_PHONE_NUMBER';
        if ($problems) return $problems;

        $values = [
            'phone_number' => $row['phone_number'],
            'channel' => $row['channel'],
            'delivery_method' => $row['delivery_method'],
            'email' => $row['email'],
            'gift_note' => $row['note'],
            'edited_by' => $user->id,
            'edited_at' => now(),
        ];

        // Usually one number in both columns; a separate survey number stays what it was.
        if ($respondent->respondent_phone_number === $respondent->phone_number) {
            $values['respondent_phone_number'] = $row['phone_number'];
        }

        // Left at the price of its level, the row keeps following the price table.
        if (rescue(fn () => $respondent->giftAmount(), null, false) !== (int) $row['gift_amount']) {
            $values += ['gift_amount' => $row['gift_amount'], 'price_level' => null];
        }

        $before = $respondent->only(['phone_number', 'channel', 'delivery_method', 'email', 'gift_amount', 'price_level']);
        $respondent->update($values);
        $respondent->syncEnvironment();

        // Whoever changes the number or the amount decides where money goes.
        Log::info('Gift edited', ['project_respondent_id' => $respondent->id, 'user_id' => $user->id, 'before' => $before, 'after' => $respondent->only(array_keys($before))]);

        return [];
    }

    /**
     * @return list<string>
     */
    private function deliveryProblems(array $row): array
    {
        $problems = [];

        if ($row['delivery_method'] === ProjectRespondent::DELIVERY_QR) {
            // Vinnet gives card codes, not a link.
            if (!config('voucher_qr.enabled')) $problems[] = 'QR_DISABLED';
            elseif ($row['channel'] !== 'gotit') $problems[] = 'QR_NEEDS_GOTIT';
        }

        if ($row['delivery_method'] === ProjectRespondent::DELIVERY_EMAIL) {
            if ($row['email'] === null) $problems[] = 'EMAIL_REQUIRED';
            if (!RespondentGiftMail::canBeSent()) $problems[] = 'EMAIL_NOT_CONFIGURED';
        }

        return $problems;
    }

    /**
     * @return array{batch_id: string, imported: int, live: int, test: int, total_amount: int}
     */
    public function import(Project $project, array $rows, User $user): array
    {
        return DB::transaction(function () use ($project, $rows, $user) {
            // Two imports at once must not hand out the same numbers.
            Project::whereKey($project->id)->lockForUpdate()->first();

            $batchId = 'IMPORT_' . now()->format('dmYHis');
            $status = $project->projectDetails->status;
            $taken = $project->projectRespondents()->toBase()->pluck('respondent_id')->flip()->all();
            $next = $this->nextNumber(array_keys($taken));
            $result = ['batch_id' => $batchId, 'imported' => 0, 'live' => 0, 'test' => 0, 'total_amount' => 0];

            foreach ($rows as $row) {
                if ($row['instance_id'] !== null) {
                    $taken[($row['shell_chainid'] ?? self::AUTO_CHAIN) . '-' . $row['instance_id']] = true;
                }
            }

            foreach ($rows as $row) {
                $chain = $row['shell_chainid'] ?? self::AUTO_CHAIN;
                $id = "{$chain}-{$row['instance_id']}";

                if ($row['instance_id'] === null) {
                    do {
                        $id = sprintf('%s-%04d', $chain, $next++);
                    } while (isset($taken[$id]));
                    $taken[$id] = true;
                }

                $environment = ProjectRespondent::environmentFor($status, $row['employee_id'], $row['location_id'], $row['gift_amount'] !== null);

                $respondent = $project->createProjectRespondents([
                    'project_id' => $project->id,
                    'location_id' => $row['location_id'],
                    'shell_chainid' => $chain,
                    'respondent_id' => $id,
                    'employee_id' => $row['employee_id'] === null ? null : $this->employeeId($row['employee_id']),
                    'province_id' => $row['province_name'] === null ? null : $this->provinceId($row['province_name']),
                    'interview_start' => now(),
                    'interview_end' => now(),
                    'respondent_phone_number' => $row['respondent_phone_number'] ?? $row['phone_number'],
                    'phone_number' => $row['phone_number'],
                    'email' => $row['email'],
                    'channel' => $row['channel'],
                    'delivery_method' => $row['delivery_method'],
                    'price_level' => $row['price_level'],
                    'gift_amount' => $row['gift_amount'],
                    'gift_note' => $row['note'],
                    'created_by' => $user->id,
                    'status' => ProjectRespondent::STATUS_RESPONDENT_PENDING,
                    'environment' => $environment,
                ]);
                $respondent->setRelation('project', $project);

                $this->tokens->createOfflineToken($respondent, $batchId);

                $result['imported']++;
                $result[$environment]++;
                $result['total_amount'] += rescue(fn () => $respondent->giftAmount(), 0, false);
            }

            return $result;
        });
    }

    // Counts on from the highest number given so far, whatever was deleted in between.
    private function nextNumber(array $respondentIds): int
    {
        $highest = 0;

        foreach ($respondentIds as $id) {
            if (preg_match('/^' . self::AUTO_CHAIN . '-(\d{1,9})$/', (string) $id, $match)) {
                $highest = max($highest, (int) $match[1]);
            }
        }

        return $highest + 1;
    }

    private function provinceId(string $name): ?int
    {
        return $this->provinceIds[$name] ??= Province::where('name', $name)->value('id');
    }

    private function employeeId(string $code): ?int
    {
        return $this->employeeIds[$code] ??= Employee::where('employee_id', $code)->value('id');
    }
}
