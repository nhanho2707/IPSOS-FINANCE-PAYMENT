<?php

namespace App\Http\Controllers;

use Illuminate\Http\Request;
use App\Exports\CancelledVouchersByProjectsExport;
use App\Exports\CancelledVouchersExport;
use App\Exports\TransactionsExport;
use App\Exports\TransactionsByProjectsExport;
use App\Http\Requests\ExportCancelledVouchersRequest;
use Illuminate\Support\Facades\Auth;
use App\Services\VinnetService;
use Carbon\Carbon;

class ExportController extends Controller
{
    public function exportTransaction(Request $request, VinnetService $vinnetService)
    {
        $request->validate([
            'from_date' => 'required|date',
            'to_date' => 'required|date'
        ]);

        $fromDate = $request->from_date;
        $toDate = $request->to_date;

        $logged_in_user = Auth::user()->username;

        $this->prepareLongRunningExport();

        $excelName = 'transaction_'
                        . Carbon::parse($fromDate)->format('Ymd')
                        . '_to_'
                        . Carbon::parse($toDate)->format('Ymd')
                        . '.xlsx';
        
        return (new TransactionsExport($fromDate, $toDate, $logged_in_user, $vinnetService))->download($excelName);
    }

    public function exportCancelledVouchers(ExportCancelledVouchersRequest $request, VinnetService $vinnetService)
    {
        $this->prepareLongRunningExport();

        $filters = $request->validated();
        $userName = Auth::user()->username;

        $export = empty($filters['project_ids'])
            ? new CancelledVouchersExport($filters['from_date'] ?? null, $filters['to_date'] ?? null, $userName, $vinnetService)
            : new CancelledVouchersByProjectsExport($filters['project_ids'], $userName, $vinnetService);

        return $export->download('cancelled_vouchers.xlsx');
    }

    public function exportTransactionByProjects(Request $request, VinnetService $vinnetService)
    {
        $request->validate([
            'project_ids' => 'required|exists:projects,id'
        ]);

        $projectIds = $request->project_ids ?? [];

        $logged_in_user = Auth::user()->username;

        $this->prepareLongRunningExport();

        return (new TransactionsByProjectsExport($projectIds, $logged_in_user, $vinnetService))->download('transactions.xlsx');
    }

    private function prepareLongRunningExport(): void
    {
        set_time_limit(0);
        ini_set('memory_limit', '1024M');
    }
}
