<?php

namespace App\Services;

use App\Models\ProjectGotItVoucherTransaction as Voucher;
use App\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

/**
 * Records that GotIt cancelled vouchers. Nothing is sent to GotIt. A cancelled voucher no longer counts as spent,
 * so its amount goes back to the balance; the exports and statistics read the same status.
 */
class GotItVoucherCancellation
{
    /**
     * @param list<int> $ids
     * @return array{changed: list<int>, skipped: int}
     */
    public function cancel(array $ids, string $cancelledOn, ?string $note, User $user): array
    {
        $date = CarbonImmutable::parse($cancelledOn);

        return $this->change($ids, 'cancelled', $user, fn ($vouchers) => $vouchers->successful(), [
            'voucher_status' => Voucher::STATUS_CANCELLED_PREFIX . $date->format('d/m/Y'),
            'cancelled_on' => $date->toDateString(),
            'cancelled_by' => $user->id,
            'cancel_note' => $note,
        ]);
    }

    /**
     * @param list<int> $ids
     * @return array{changed: list<int>, skipped: int}
     */
    public function restore(array $ids, User $user): array
    {
        return $this->change($ids, 'restored', $user, fn ($vouchers) => $vouchers->cancelled(), [
            'voucher_status' => Voucher::STATUS_VOUCHER_SUCCESS,
            'cancelled_on' => null,
            'cancelled_by' => null,
            'cancel_note' => null,
        ]);
    }

    /**
     * The vouchers behind a pasted list of order codes or serial numbers, and the codes that match none.
     *
     * @param list<string> $codes
     */
    public function lookup(array $codes): array
    {
        $columns = ['transaction_ref_id', 'voucher_serial', 'voucher_serial_group'];
        $codes = array_values(array_unique(array_map('trim', $codes)));

        $vouchers = Voucher::query()
            ->with(['respondent.project', 'cancelledBy'])
            ->where(fn ($query) => $query->successful()->orWhere(fn ($cancelled) => $cancelled->cancelled()))
            ->where(function ($query) use ($columns, $codes) {
                foreach ($columns as $column) {
                    $query->orWhereIn($column, $codes);
                }
            })
            ->orderBy('id')
            ->get();

        $known = $vouchers->flatMap(fn (Voucher $voucher) => array_values($voucher->only($columns)))->filter()->map('strtolower')->flip();

        return [$vouchers, array_values(array_filter($codes, fn (string $code) => !$known->has(strtolower($code))))];
    }

    private function change(array $ids, string $what, User $user, \Closure $only, array $values): array
    {
        $ids = array_values(array_unique($ids));

        // Locked, so two people marking the same list do not overwrite each other's date and note.
        $changed = DB::transaction(function () use ($ids, $only, $values) {
            $found = $only(Voucher::query()->whereKey($ids))->lockForUpdate()->pluck('id')->all();
            Voucher::whereKey($found)->update($values);

            return $found;
        });

        if ($changed) {
            Log::info("GotIt vouchers {$what}", ['voucher_ids' => $changed, 'user_id' => $user->id] + array_filter([
                'cancelled_on' => $values['cancelled_on'], 'note' => $values['cancel_note'],
            ]));
        }

        return ['changed' => $changed, 'skipped' => count($ids) - count($changed)];
    }
}
