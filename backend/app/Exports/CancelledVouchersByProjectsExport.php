<?php

namespace App\Exports;

use App\Models\ProjectGotItVoucherTransaction;
use Illuminate\Database\Query\Builder;

/**
 * The export by project, reduced to the respondents with a voucher GotIt cancelled. Amount and status are those of
 * the cancelled voucher, also when the respondent was paid through Vinnet or with a new voucher afterwards.
 */
class CancelledVouchersByProjectsExport extends TransactionsByProjectsExport
{
    protected function vinnetTransactions(): Builder
    {
        return parent::vinnetTransactions()->whereRaw('1 = 0');
    }

    protected function gotitTransactions(): Builder
    {
        return $this->gotitVouchers()->where('voucher_status', 'like', ProjectGotItVoucherTransaction::CANCELLED_PATTERN);
    }

    protected function sheetName(): string
    {
        return 'Cancelled vouchers';
    }

    public function query(): Builder
    {
        return parent::query()->whereNotNull('gt.project_respondent_id');
    }
}
