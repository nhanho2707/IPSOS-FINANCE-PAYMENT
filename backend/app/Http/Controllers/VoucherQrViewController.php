<?php

namespace App\Http\Controllers;

use App\Http\Requests\IndexVoucherQrViewRequest;
use App\Http\Requests\OpenVoucherQrRequest;
use App\Http\Resources\VoucherQrViewResource;
use App\Models\ProjectRespondent;
use App\Models\VoucherQrView;
use App\Services\VoucherQrAccess;
use Endroid\QrCode\Builder\Builder as QrBuilder;
use Endroid\QrCode\Writer\PngWriter;
use Illuminate\Http\JsonResponse;

class VoucherQrViewController extends Controller
{
    public function __construct(private readonly VoucherQrAccess $access)
    {
    }

    /**
     * Who opened which voucher as a QR code, also the attempts that were stopped.
     */
    public function index(IndexVoucherQrViewRequest $request): JsonResponse
    {
        $page = VoucherQrView::query()
            ->when($request->validated('project_id'), fn ($query, $projectId) => $query->whereRelation('voucher.respondent', 'project_id', $projectId))
            ->when($request->validated('user_id'), fn ($query, $userId) => $query->where('user_id', $userId))
            ->with([
                'user:id,name',
                'voucher:id,project_respondent_id,transaction_ref_id,voucher_value',
                'voucher.respondent:id,project_id,respondent_id',
                'voucher.respondent.project:id,internal_code,project_name',
            ])
            ->latest('id')
            ->paginate($request->integer('per_page', 25));

        return response()->json([
            'status_code' => 200,
            'message' => 'Successful.',
            'data' => VoucherQrViewResource::collection($page->items()),
            'meta' => [
                'current_page' => $page->currentPage(),
                'last_page' => $page->lastPage(),
                'total' => $page->total(),
            ],
        ]);
    }

    /**
     * The voucher as a QR code, for staff to show or pass on: one respondent at a time, and only through VoucherQrAccess.
     */
    public function store(OpenVoucherQrRequest $request, int $projectId, int $projectRespondentId): JsonResponse
    {
        $respondent = ProjectRespondent::where('project_id', $projectId)->find($projectRespondentId);

        if (!$respondent || !$respondent->canShowVoucherQr()) {
            return response()->json(['status_code' => 404, 'message' => 'Đáp viên này không có voucher để hiện mã QR.'], 404);
        }

        $view = $this->access->open($respondent, $request->user(), $request->ip(), $request->validated('reason'));
        $voucher = $view->voucher;

        return response()->json([
            'status_code' => 200,
            'message' => 'Successful.',
            'data' => [
                'voucher_link' => $voucher->giftLink(),
                'qr_code' => QrBuilder::create()->writer(new PngWriter())->data($voucher->giftLink())->size(480)->margin(16)->build()->getDataUri(),
                'amount' => (int) $voucher->voucher_value,
                'expired_date' => $voucher->voucher_expired_date,
                'earlier' => $this->access->earlier($voucher, $view),
            ],
        ]);
    }
}
