<?php

namespace App\Services;

use App\Exceptions\VoucherQrException;
use App\Http\Resources\VoucherQrViewResource;
use App\Models\Notification;
use App\Models\ProjectGotItVoucherTransaction;
use App\Models\ProjectRespondent;
use App\Models\User;
use App\Models\VoucherQrView;
use Carbon\CarbonInterface;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

/**
 * The only way to the QR code of a voucher, which is as good as money. Every opening is written down before the code
 * is given, one account can open a limited number of vouchers, and a voucher that was opened before needs a reason.
 */
class VoucherQrAccess
{
    private const WINDOW_MINUTES = 10;

    // Kept here and not in the config file, so neither a slip in .env nor an old config cache switches a limit off.
    private const DEFAULT_PER_WINDOW = 20;
    private const DEFAULT_PER_DAY = 100;

    // Within this time the same person can open it again without a reason, e.g. after closing it by mistake.
    private const REASON_AFTER_MINUTES = 15;

    private const HISTORY_ROWS = 10;

    /**
     * @throws VoucherQrException when a reason is missing or a limit is reached
     */
    public function open(ProjectRespondent $respondent, User $user, ?string $ip, ?string $reason): VoucherQrView
    {
        $voucher = $respondent->vouchersWithLink()->latest('id')->firstOrFail();

        [$view, $refusal] = DB::transaction(function () use ($voucher, $user, $ip, $reason) {
            // One at a time per account: openings sent together would otherwise all be counted as the first one.
            User::whereKey($user->id)->lockForUpdate()->first();

            $limit = $this->reachedLimit($user, $voucher);

            if (!$limit && $reason === null && $this->needsReason($user, $voucher)) {
                return [null, new VoucherQrException('Mã này đã được mở trước đó. Vui lòng nhập lý do để mở lại.', 422, ['earlier' => $this->earlier($voucher)])];
            }

            $view = VoucherQrView::create([
                'voucher_transaction_id' => $voucher->id,
                'user_id' => $user->id,
                'result' => $limit ? VoucherQrView::BLOCKED : VoucherQrView::SHOWN,
                'reason' => $reason,
                'ip_address' => $ip,
            ]);

            if (!$limit) {
                return [$view, null];
            }

            $this->alertAdmins($user, $voucher, $limit);

            return [$view, new VoucherQrException("Bạn đã mở mã QR của {$limit['count']} đáp viên và tạm thời không mở thêm được.", 429, $limit)];
        }, 3);

        // A second trace outside the database. Never the link.
        $trace = ['project_respondent_id' => $respondent->id, 'voucher_transaction_id' => $voucher->id, 'user_id' => $user->id, 'ip' => $ip];

        if ($refusal) {
            if ($view) {
                Log::warning('Voucher QR limit reached', $trace);
            }

            throw $refusal;
        }

        Log::info('Voucher QR shown', $trace);

        return $view->setRelation('voucher', $voucher);
    }

    /**
     * Who had this code before, the latest first.
     *
     * @return array{count: int, latest: \Illuminate\Http\Resources\Json\AnonymousResourceCollection}
     */
    public function earlier(ProjectGotItVoucherTransaction $voucher, ?VoucherQrView $current = null): array
    {
        $views = VoucherQrView::shown()->where('voucher_transaction_id', $voucher->id)->whereKeyNot($current?->id);

        return [
            'count' => (clone $views)->count(),
            'latest' => VoucherQrViewResource::collection($views->with('user:id,name')->latest('id')->limit(self::HISTORY_ROWS)->get()),
        ];
    }

    private function needsReason(User $user, ProjectGotItVoucherTransaction $voucher): bool
    {
        $views = VoucherQrView::shown()->where('voucher_transaction_id', $voucher->id);

        return (clone $views)->exists()
            && $views->where('user_id', $user->id)->where('created_at', '>', now()->subMinutes(self::REASON_AFTER_MINUTES))->doesntExist();
    }

    /**
     * A voucher counts once, when this account opens it for the first time.
     *
     * @return array{count: int, minutes: ?int, retry_at: string}|null
     */
    private function reachedLimit(User $user, ProjectGotItVoucherTransaction $voucher): ?array
    {
        $opened = VoucherQrView::shown()->where('user_id', $user->id);

        if ((clone $opened)->where('voucher_transaction_id', $voucher->id)->exists()) {
            return null;
        }

        $firstOpenings = fn (CarbonInterface $since) => (clone $opened)
            ->selectRaw('MIN(created_at) as first_opened_at')
            ->groupBy('voucher_transaction_id')
            ->having('first_opened_at', '>', $since)
            ->orderBy('first_opened_at')
            ->pluck('first_opened_at');

        $today = $firstOpenings(today())->count();

        if ($today >= ((int) config('voucher_qr.per_day') ?: self::DEFAULT_PER_DAY)) {
            return ['count' => $today, 'minutes' => null, 'retry_at' => today()->addDay()->toIso8601String()];
        }

        $recent = $firstOpenings(now()->subMinutes(self::WINDOW_MINUTES));
        $surplus = $recent->count() - ((int) config('voucher_qr.per_10_minutes') ?: self::DEFAULT_PER_WINDOW);

        if ($surplus >= 0) {
            // The next one is free when this opening is no longer within the last minutes.
            $retryAt = Carbon::parse($recent[$surplus])->addMinutes(self::WINDOW_MINUTES)->ceilMinute();

            return ['count' => $recent->count(), 'minutes' => self::WINDOW_MINUTES, 'retry_at' => $retryAt->toIso8601String()];
        }

        return null;
    }

    /**
     * Tells the other Admins, who can ask GotIt to lock the vouchers. The type is worded by NotificationBell.
     */
    private function alertAdmins(User $user, ProjectGotItVoucherTransaction $voucher, array $limit): void
    {
        $about = ['type' => 'voucher_qr_limit', 'created_by' => $user->id];

        // Somebody who keeps trying is reported again every few minutes, not with every attempt.
        if (Notification::where($about)->where('created_at', '>', now()->subMinutes(self::WINDOW_MINUTES))->exists()) {
            return;
        }

        $project = $voucher->respondent->project;
        $period = $limit['minutes'] ? "within {$limit['minutes']} minutes" : 'in one day';

        $admins = User::where('is_active', true)
            ->whereKeyNot($user->id)
            ->whereHas('userDetails.role', fn ($role) => $role->where('name', 'Admin'))
            ->pluck('id');

        foreach ($admins as $adminId) {
            // One line per account in the bell until it is read.
            Notification::firstOrNew($about + ['user_id' => $adminId, 'read_at' => null])->forceFill([
                'project_id' => $project->id,
                'message' => "{$user->name} opened the voucher QR codes of {$limit['count']} respondents {$period} and was stopped · {$project->internal_code} {$project->project_name}",
                'data' => [
                    'actor' => $user->name,
                    'count' => $limit['count'],
                    'minutes' => $limit['minutes'],
                    'internal_code' => $project->internal_code,
                    'project_name' => $project->project_name,
                ],
                'url' => "/project-management/projects/{$project->id}/gifts?qr_by={$user->id}",
                'created_at' => now(),
            ])->save();
        }
    }
}
