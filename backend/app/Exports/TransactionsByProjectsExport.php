<?php

namespace App\Exports;

use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;
use App\Models\ProjectGotItVoucherTransaction;
use App\Services\VinnetService;

class TransactionsByProjectsExport extends StreamedXlsxExport
{
    protected $projectIds;
    protected $userName;
    protected $vinnetService;

    public function __construct($projectIds, $userName, VinnetService $vinnetService)
    {
        $this->projectIds = $projectIds;
        $this->userName = $userName;
        $this->vinnetService = $vinnetService;
    }

    public function query(): Builder
    {
        $vinnetTransactions = DB::table('project_vinnet_transactions')
                                    ->select(
                                        'project_respondent_id',
                                        DB::raw('SUM(total_amt) as total_amount'),
                                        DB::raw("GROUP_CONCAT(
                                            vinnet_token_message
                                            SEPARATOR '###'
                                        ) as statuses"),
                                        DB::raw("GROUP_CONCAT(
                                            vinnet_invoice_comment
                                            SEPARATOR '###'
                                        ) as invoice_comments")
                                    )
                                    ->whereIn('vinnet_token_message', [
                                        'Thành công',
                                        'Voucher được cập nhật thành công.'
                                    ])
                                    ->groupBy('project_respondent_id');
        
        $gotitTransactions = DB::table('project_gotit_voucher_transactions')
                                    ->select(
                                        'project_respondent_id',
                                        DB::raw('SUM(voucher_value) as total_amount'),
                                        DB::raw("GROUP_CONCAT(
                                            voucher_status
                                            SEPARATOR '###'
                                        ) as statuses"),
                                        DB::raw("GROUP_CONCAT(
                                            invoice_comment
                                            SEPARATOR '###'
                                        ) as invoice_comments")
                                    )
                                    ->whereIn('voucher_status', [
                                        'Thành công',
                                        'Voucher được cập nhật thành công.'
                                    ])
                                    ->orWhere(
                                        'voucher_status',
                                        'LIKE',
                                        ProjectGotItVoucherTransaction::CANCELLED_PATTERN
                                    )
                                    ->groupBy('project_respondent_id');

        return DB::table('project_respondents as pr')
                    ->leftJoin('projects as p', 'p.id', '=', 'pr.project_id')
                    ->join('project_details as pd', 'pd.project_id', '=', 'p.id')
                    ->leftJoin('provinces as pv', 'pv.id', '=', 'pr.province_id')
                    ->leftJoin('employees as emp', 'emp.id', '=', 'pr.employee_id')
                    ->leftJoinSub($vinnetTransactions, 'vt', function($join){
                        $join->on('vt.project_respondent_id', '=', 'pr.id');
                    })
                    ->leftJoinSub($gotitTransactions, 'gt', function($join){
                        $join->on('gt.project_respondent_id', '=', 'pr.id');
                    })
                    ->whereIn('pr.channel', [
                        'vinnet',
                        'gotit',
                        'other',
                        'email'
                    ])
                    ->whereIn('pr.project_id', $this->projectIds)
                    ->orderBy('pr.id')
                    ->select([
                        'pd.symphony',
                        'p.internal_code',
                        'p.project_name',
                        'pr.shell_chainid',
                        'emp.employee_id',
                        'emp.first_name',
                        'emp.last_name',
                        'pv.name as province_name',
                        'pr.interview_start',
                        'pr.interview_end',
                        'pr.respondent_phone_number',
                        'pr.phone_number',
                        'pr.status as project_respondent_status',
                        'pr.reject_message',
                        'pr.location_id',
                        'pr.environment',
                        'pr.delivery_method',
                        DB::raw("COALESCE(vt.total_amount, gt.total_amount) as amount"),
                        // Both, so a cancelled voucher still shows when the respondent was paid through Vinnet afterwards.
                        DB::raw("CONCAT_WS('###', vt.statuses, gt.statuses) as status"),
                        DB::raw("COALESCE(vt.invoice_comments, gt.invoice_comments) as invoice_comment")
                    ]);
    }

    public function map($row): array
    {
        return [
            $row->symphony,
            $row->internal_code,
            $row->project_name,
            $row->shell_chainid,
            $row->employee_id,
            $row->first_name,
            $row->last_name,
            $row->province_name,
            $row->interview_start,
            $row->interview_end,
            $this->maskPhone($row->respondent_phone_number),
            $this->maskPhone($row->phone_number),
            $row->project_respondent_status,
            $row->reject_message,
            $row->location_id,
            $row->environment,
            $row->delivery_method,
            $row->amount,
            $row->status,
            $row->invoice_comment
        ];
    }

    public function headings(): array
    {
        return [
            'Symphony',
            'Internal_code',
            'Project_name',
            'Shell_chainid',
            'Employee ID',
            'First Name',
            'Last Name',
            'Province Name',
            'Interview Start',
            'Interview End',
            'Respondent Phone Number',
            'Phone Number',
            'Project Respondent Status',
            'Reject Message',
            'Location ID',
            'Environment',
            'Delivery Method',
            'Amount',
            'Status',
            'Invoice Comment'
        ];
    }
}

