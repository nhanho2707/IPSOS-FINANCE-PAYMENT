<?php

namespace App\Exports;

use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;
use App\Constants\TransactionStatus;
use App\Models\ProjectGotItVoucherTransaction;
use App\Services\VinnetService;

class TransactionsExport extends StreamedXlsxExport
{
    protected $fromDate;
    protected $toDate;
    protected $userName;
    protected $vinnetService;

    public function __construct($fromDate, $toDate, $userName, VinnetService $vinnetService)
    {
        $this->fromDate = $fromDate;
        $this->toDate = $toDate;
        $this->userName = $userName;
        $this->vinnetService = $vinnetService;
    }

    /**
     * One row per paid Vinnet card and per GotIt voucher, also the vouchers GotIt cancelled later. They are listed
     * side by side because a respondent whose voucher was cancelled may have been paid through Vinnet afterwards.
     */
    protected function transactions(): Builder
    {
        $period = [$this->fromDate, $this->toDate];

        $gotit = $this->gotitVouchers()
            ->where(fn ($query) => $query
                ->where('voucher_status', ProjectGotItVoucherTransaction::STATUS_VOUCHER_SUCCESS)
                ->orWhere('voucher_status', 'like', ProjectGotItVoucherTransaction::CANCELLED_PATTERN))
            ->whereBetween('created_at', $period);

        return DB::table('project_vinnet_transactions')
            ->where('vinnet_token_message', TransactionStatus::VINNET_SUCCESS)
            ->whereBetween('created_at', $period)
            ->select([
                'project_respondent_id',
                DB::raw("'vinnet' as channel"),
                'id',
                'vinnet_payservice_requuid as transaction_id',
                'vinnet_invoice_comment as invoice_comment',
                'created_at',
                'total_amt as amount',
                'discount',
                'payment_amt',
                DB::raw('payment_amt / 1.1 as thanh_toan'),
                'vinnet_token_message as status',
            ])
            ->unionAll($gotit);
    }

    protected function gotitVouchers(): Builder
    {
        return DB::table('project_gotit_voucher_transactions')->select([
            'project_respondent_id',
            DB::raw("'gotit' as channel"),
            'id',
            'transaction_ref_id as transaction_id',
            'invoice_comment',
            'created_at',
            'voucher_value as amount',
            DB::raw('NULL as discount'),
            DB::raw('NULL as payment_amt'),
            'voucher_value as thanh_toan',
            'voucher_status as status',
        ]);
    }

    public function query(): Builder
    {
        return DB::query()
                    ->fromSub($this->transactions(), 't')
                    ->join('project_respondents as pr', 'pr.id', '=', 't.project_respondent_id')
                    ->join('projects as p', 'p.id', '=', 'pr.project_id')
                    ->leftJoin('provinces as pv', 'pv.id', '=', 'pr.province_id')
                    ->leftJoin('employees as ep', 'ep.id', '=', 'pr.employee_id')
                    ->whereIn('pr.channel', [
                        'vinnet',
                        'gotit',
                        'other',
                        'email'
                    ])
                    ->orderBy('pr.id')
                    ->orderBy('t.created_at')
                    ->orderBy('t.id')
                    ->select([
                        DB::raw('MONTH(t.created_at) as month'),
                        't.invoice_comment',
                        't.transaction_id',
                        'pr.service_code',
                        't.created_at',
                        't.channel',
                        'pr.phone_number',
                        't.amount',
                        't.discount',
                        't.payment_amt',
                        't.thanh_toan',
                        't.status',
                        'p.project_name',
                        'pv.name as province_name',
                        'p.internal_code',
                        DB::raw("(select pd.symphony from project_details as pd where pd.project_id = p.id) as symphony"),
                        'pr.shell_chainid',
                        'pr.respondent_id',
                        'pr.respondent_phone_number',
                        'ep.employee_id',
                        'ep.first_name',
                        'ep.last_name',
                        'pr.interview_start',
                        'pr.interview_end'
                    ]);
    }

    public function map($row): array
    {
        return [
            $row->month,
            $row->invoice_comment,
            $this->userName,
            $row->transaction_id,
            $row->transaction_id,
            $row->transaction_id,
            $row->channel == 'gotit' ? $this->vinnetService->getProviceByPhoneNumber((string) $row->phone_number) : $this->vinnetService->getProviceByServiceCode((string) $row->service_code),
            optional($row->created_at) ? date('d/m/Y H:i:s', strtotime($row->created_at)) : '',
            $row->channel == 'gotit' ? "DAYONE" : "VINNET",
            $this->maskPhone($row->phone_number),
            $row->amount ?? '',
            $row->amount ?? '',
            $row->channel == 'gotit' ? ($row->amount ?? '') : ($row->payment_amt ?? ''),
            $row->status,
            "QUA",
            $row->discount ?? '',
            $row->project_name,
            $row->province_name,
            $row->symphony,
            $row->thanh_toan,
            '',
            '',
            '',
            $row->channel == 'gotit' ? "DAYONE" : "VINNET",
            $row->internal_code,
            $row->shell_chainid,
            $row->respondent_id,
            $row->employee_id,
            $row->first_name,
            $row->last_name,
            $row->interview_start,
            $row->interview_end
        ];
    }

    public function headings(): array
    {
        return [
            'THANG',
            'STATUS',
            'NGƯỜI NẠP',
            'MÃ ĐƠN HÀNG',
            'MÃ REQUEST',
            'NGƯỜI TẠO',
            'LOẠI SẢN PHẨM',
            'THỜI GIAN GIAO DỊCH',
            'NHÀ CUNG CẤP',
            'SỐ ĐIỆN THOẠI',
            'MỆNH GIÁ (VNĐ)',
            'NẠP THÀNH CÔNG (VNĐ)',
            'THANH TOÁN',
            'TRẠNG THÁI',
            'ĐT / QUÀ',
            'CHIÊT KHẤU',
            'TÊN DỰ ÁN',
            'KHU VỰC',
            'SYMPHONY',
            'THÀNH TIỀN',
            'TÀI KHOẢN',
            'TÌNH TRẠNG DỰ ÁN',
            'PO NUMBER',
            'VENDOR',
            'INTERNAL_CODE',
            'SHELL_CHAINID',
            'RESPONDENT_ID',
            'EMPLOYEE',
            'FIRST_NAME',
            'LAST_NAME',
            'INTERVIEW_START',
            'INTERVIEW_END'
        ];
    }
}
