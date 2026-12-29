<?php

namespace App\Http\Controllers;

use App\Http\Requests\CancelGotItVouchersRequest;
use App\Http\Requests\IndexGotItVoucherRequest;
use App\Http\Requests\LookupGotItVouchersRequest;
use App\Http\Requests\RestoreGotItVouchersRequest;
use App\Http\Resources\GotItVoucherResource;
use App\Models\ProjectGotItVoucherTransaction;
use App\Services\GotItVoucherCancellation;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;

class GotItVoucherController extends Controller
{
    public function __construct(private readonly GotItVoucherCancellation $cancellation)
    {
    }

    public function index(IndexGotItVoucherRequest $request): JsonResponse
    {
        $cancelled = $request->validated('status') === 'cancelled';
        $vouchers = $this->search($request->validated('search'));

        // The latest cancellation first; the ones marked in the database before have no date and come last.
        $page = ($cancelled ? (clone $vouchers)->cancelled()->orderByDesc('cancelled_on') : (clone $vouchers)->successful())
            ->with(['respondent.project', 'cancelledBy'])
            ->orderByDesc('id')
            ->paginate($request->integer('per_page', 25));

        return response()->json([
            'status_code' => 200,
            'message' => 'Successfully.',
            'data' => GotItVoucherResource::collection($page->items()),
            'meta' => [
                'current_page' => $page->currentPage(),
                'last_page' => $page->lastPage(),
                'total' => $page->total(),
                'counts' => [
                    'success' => (clone $vouchers)->successful()->count(),
                    'cancelled' => (clone $vouchers)->cancelled()->count(),
                ],
            ],
        ]);
    }

    public function lookup(LookupGotItVouchersRequest $request): JsonResponse
    {
        [$vouchers, $missing] = $this->cancellation->lookup($request->validated('codes'));

        return response()->json([
            'status_code' => 200,
            'message' => 'Successfully.',
            'data' => GotItVoucherResource::collection($vouchers),
            'missing' => $missing,
        ]);
    }

    public function cancel(CancelGotItVouchersRequest $request): JsonResponse
    {
        return $this->changed($this->cancellation->cancel(
            $request->validated('ids'), $request->validated('cancelled_on'), $request->validated('note'), $request->user()
        ));
    }

    public function restore(RestoreGotItVouchersRequest $request): JsonResponse
    {
        return $this->changed($this->cancellation->restore($request->validated('ids'), $request->user()));
    }

    private function changed(array $result): JsonResponse
    {
        return response()->json(['status_code' => 200, 'message' => 'Successfully.', 'data' => $result]);
    }

    private function search(?string $term): Builder
    {
        $term = trim((string) $term);
        $vouchers = ProjectGotItVoucherTransaction::query();

        if ($term === '') {
            return $vouchers;
        }

        $like = '%' . addcslashes($term, '\\%_') . '%';
        // Phone numbers are stored without spaces.
        $phone = '%' . addcslashes(preg_replace('/\s+/', '', $term), '\\%_') . '%';

        return $vouchers->where(fn ($query) => $query
            ->where('transaction_ref_id', 'like', $like)
            ->orWhere('voucher_serial', 'like', $like)
            ->orWhere('voucher_serial_group', 'like', $like)
            ->orWhereHas('respondent', fn ($respondent) => $respondent
                ->where('respondent_id', 'like', $like)
                ->orWhere('phone_number', 'like', $phone)
                ->orWhereHas('project', fn ($project) => $project
                    ->where('internal_code', 'like', $like)
                    ->orWhere('project_name', 'like', $like))));
    }
}
