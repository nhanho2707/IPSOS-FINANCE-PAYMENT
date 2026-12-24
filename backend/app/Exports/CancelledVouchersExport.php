<?php

namespace App\Exports;

use App\Models\ProjectGotItVoucherTransaction;
use App\Services\VinnetService;
use Illuminate\Database\Query\Builder;

/**
 * Every voucher GotIt cancelled, whenever it was bought. Same columns as the export by date, so Finance can find
 * the rows in the files it already has by their transaction id.
 */
class CancelledVouchersExport extends TransactionsExport
{
    public function __construct($userName, VinnetService $vinnetService)
    {
        parent::__construct(null, null, $userName, $vinnetService);
    }

    protected function transactions(): Builder
    {
        return $this->gotitVouchers()->where('voucher_status', 'like', ProjectGotItVoucherTransaction::CANCELLED_PATTERN);
    }
}
