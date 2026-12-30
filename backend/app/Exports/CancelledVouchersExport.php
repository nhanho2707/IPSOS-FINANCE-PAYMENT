<?php

namespace App\Exports;

use App\Models\ProjectGotItVoucherTransaction;
use App\Services\VinnetService;
use Illuminate\Database\Query\Builder;

/**
 * The vouchers GotIt cancelled: all of them, or those bought in a period, which are the cancelled rows of the
 * export by date. Same columns as that export, so Finance can find the rows in the files it already has by their
 * transaction id.
 */
class CancelledVouchersExport extends TransactionsExport
{
    public function __construct(?string $fromDate, ?string $toDate, $userName, VinnetService $vinnetService)
    {
        parent::__construct($fromDate, $toDate, $userName, $vinnetService);
    }

    protected function sheetName(): string
    {
        return 'Cancelled vouchers';
    }

    protected function transactions(): Builder
    {
        return $this->gotitVouchers()
            ->where('voucher_status', 'like', ProjectGotItVoucherTransaction::CANCELLED_PATTERN)
            ->when($this->fromDate && $this->toDate, fn ($query) => $query->whereBetween('created_at', [$this->fromDate, $this->toDate]));
    }
}
