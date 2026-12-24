<?php

namespace App\Http\Controllers;

use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Auth;
use Illuminate\Http\JsonResponse;
use Symfony\Component\HttpFoundation\Response;
use App\Models\User;
use App\Models\Project;
use App\Models\ProjectRespondent;
use App\Http\Requests\ImportProjectRespondentsRequest;
use App\Http\Requests\ProjectRespondentIndexRequest;
use App\Http\Requests\UpdateGiftRespondentRequest;
use App\Http\Resources\ProjectRespondentResource;
use App\Services\OfflineRespondentImportService;
use Endroid\QrCode\Builder\Builder as QrBuilder;
use Endroid\QrCode\Writer\PngWriter;

class ProjectRespondentController extends Controller
{
    public function show(ProjectRespondentIndexRequest $request, $projectId)
    {
        try
        {
            $logged_in_user = Auth::user()->id;

            if(!in_array(Auth::user()->userDetails->role->name, ['Admin', 'Scripter'])){
                
                return response()->json([
                    'status_code' => 403,
                    'message' => 'You do not have permission.'
                ]);
            }
            
            try
            {
                $project = Project::findOrFail($projectId);
            } 
            catch(\Exception $e)
            {
                Log::error('The project not found: ' . $e->getMessage());

                return response()->json([
                    'status_code' => 404,
                    'message' => Project::STATUS_PROJECT_NOT_FOUND
                ]);
            }

            $perPage = $request->input('perPage', 10);
            $giftStatus = $request->input('status');

            $respondents = ProjectRespondent::query()
                ->where('project_id', $project->id)
                ->search($request->input('searchTerm'));

            // Counted before the status filter so every tab shows its own total for the current search.
            $statusCounts = ProjectRespondent::giftStatusCounts($respondents);

            $query = (clone $respondents)->with([
                'province:id,name',
                'employee:id,employee_id,first_name,last_name',
                'token',
                'creator:id,name',
                'editor:id,name',
            ])->withExists('vouchersWithLink');

            if($giftStatus){
                $query->withGiftStatus($giftStatus);
            }
            
            $projectRespondents = $query->orderBy('id')->paginate($perPage);

            // The resource works out each row's live/test from the project's status; share one loaded project.
            $project->loadMissing('projectDetails');
            $projectRespondents->getCollection()->each->setRelation('project', $project);

            return response()->json([
                'status_code' => 400,
                'message' => 'List of respondents requested successfully',
                'data' => ProjectRespondentResource::collection($projectRespondents),
                'meta' => [
                    'current_page' => $projectRespondents->currentPage(),
                    'per_page' => $projectRespondents->perPage(),
                    'total' => $projectRespondents->total(),
                    'last_page' => $projectRespondents->lastPage(),
                    'status_counts' => $statusCounts,
                ]
            ]);
        } 
        catch(\Exception $e){
            Log::error($e->getMessage());
            
            return response()->json([
                'status_code' => 400,
                'message' => $e->getMessage(),
                'error' => $e->getMessage()
            ], 400);
        }
    }

    public function bulkImportOfflineProjectRespondents(ImportProjectRespondentsRequest $request, $projectId, OfflineRespondentImportService $importer)
    {
        try
        {
            $logged_in_user = Auth::user()->id;

            if(!in_array(Auth::user()->userDetails->role->name, ['Admin', 'Scripter'])){
                
                return response()->json([
                    'status_code' => 403,
                    'message' => 'You do not have permission.'
                ]);
            }
            
            try
            {
                $project = Project::findOrFail($projectId);
            } 
            catch(\Exception $e)
            {
                Log::error('The project not found: ' . $e->getMessage());

                return response()->json([
                    'status_code' => 404,
                    'message' => Project::STATUS_PROJECT_NOT_FOUND
                ]);
            }

            $validatedRequest = $request->validated();

            $errors = $importer->errors($project, $validatedRequest['project_respondents']);

            if(!empty($errors)){
                Log::error("Import Data Fails: ", $errors);

                return response()->json([
                    'status_code' => 422,
                    'message' => 'Import failed. Please fix the errors and try again.',
                    'error_count' => count($errors),
                    'errors' => $errors
                ], 422);
            }

            try
            {
                $result = $importer->import($project, $validatedRequest['project_respondents'], $request->user());

                return response()->json([
                    'status_code' => 900,
                    'message' => 'Import successfully',
                    'batch_id' => $result['batch_id'],
                    'imported_count' => $result['imported'],
                    'live_count' => $result['live'],
                    'test_count' => $result['test'],
                    'total_amount' => $result['total_amount'],
                    'project_status' => $project->projectDetails->status,
                ]);
            }
            catch (\Throwable $e) {
                Log::error($e->getMessage());

                return response()->json([
                    'status_code' => 500,
                    'message' => $e->getMessage(),
                    'error' => $e->getMessage()
                ], 500);
            }
        } catch(\Exception $e){
            Log::error($e->getMessage());
            
            return response()->json([
                'status_code' => 400,
                'message' => $e->getMessage(),
                'error' => $e->getMessage()
            ], 400);
        }
    }

    public function update(UpdateGiftRespondentRequest $request, int $projectId, int $projectRespondentId, OfflineRespondentImportService $importer): JsonResponse
    {
        $respondent = ProjectRespondent::where('project_id', $projectId)->find($projectRespondentId);

        if (!$respondent) {
            return response()->json(['status_code' => 404, 'message' => 'Không tìm thấy đáp viên.'], 404);
        }

        // The lock of sending the gift: a row on its way out can no longer be changed.
        $lock = $respondent->giftLock();
        $locked = $lock->get();

        try {
            if (!$locked || !$respondent->refresh()->isEditableGift()) {
                return response()->json(['status_code' => 409, 'message' => 'Chỉ sửa được đáp viên đã nhập ở trang Quà tặng và chưa gửi quà.'], 409);
            }

            $problems = $importer->update($respondent, $request->validated(), $request->user());
        } finally {
            if ($locked) $lock->release();
        }

        if ($problems) {
            return response()->json([
                'status_code' => 422,
                'message' => 'The gift was not changed.',
                'errors' => array_map(fn (string $type) => ['row' => null, 'type' => $type, 'respondent_id' => $respondent->respondent_id], $problems),
            ], 422);
        }

        return response()->json(['status_code' => 200, 'message' => 'Successful.', 'data' => new ProjectRespondentResource($respondent->refresh())]);
    }

    /**
     * The voucher as a QR code, for staff to show or pass on. The link is as good as money, so it is only given
     * here, one respondent at a time, and never written to the log.
     */
    public function voucherQr(Request $request, int $projectId, int $projectRespondentId): JsonResponse
    {
        $respondent = ProjectRespondent::where('project_id', $projectId)->find($projectRespondentId);

        if (!$respondent || !$respondent->canShowVoucherQr()) {
            return response()->json(['status_code' => 404, 'message' => 'Đáp viên này không có voucher để hiện mã QR.'], 404);
        }

        $voucher = $respondent->vouchersWithLink()->latest('id')->first();

        Log::info('Voucher QR shown', ['project_respondent_id' => $respondent->id, 'user_id' => $request->user()->id]);

        return response()->json([
            'status_code' => 200,
            'message' => 'Successful.',
            'data' => [
                'voucher_link' => $voucher->giftLink(),
                'qr_code' => QrBuilder::create()->writer(new PngWriter())->data($voucher->giftLink())->size(480)->margin(16)->build()->getDataUri(),
                'amount' => (int) $voucher->voucher_value,
                'expired_date' => $voucher->voucher_expired_date,
            ],
        ]);
    }

    public function bulkRemoveProjectRespondent(Request $request, $projectId, $projectRespondentId)
    {
        try
        {
            $logged_in_user = Auth::user()->id;

            if(!in_array(Auth::user()->userDetails->role->name, ['Admin', 'Scripter'])){
                
                return response()->json([
                    'status_code' => 403,
                    'message' => 'You do not have permission.'
                ]);
            }
            
            try
            {
                $project = Project::findOrFail($projectId);
            } 
            catch(\Exception $e){
                Log::error('The project not found: ' . $e->getMessage());

                return response()->json([
                    'status_code' => 404,
                    'message' => Project::STATUS_PROJECT_NOT_FOUND
                ]);
            }

            $request->validate([
                'shell_chainid' => "required|string",
                'respondent_id' => "required|string"
            ]);

            $projectRespondent = ProjectRespondent::where('id', $projectRespondentId)
                                        ->where('project_id', $projectId)
                                        ->firstOrFail();

            if($projectRespondent->shell_chainid != $request->shell_chainid ||
                $projectRespondent->respondent_id != $request->respondent_id
            ){
                return response()->json([
                    'success' => false,
                    'message' => 'Respondent data mismatch. Delete aborted.'
                ]);
            }

            $projectRespondent->delete();

            Log::info('Gift removed', ['project_respondent_id' => $projectRespondent->id, 'phone_number' => $projectRespondent->phone_number, 'user_id' => $logged_in_user]);

            return response()->json([
                'success' => true,
                'message' => 'Respondent deleted successfully'
            ]);

        } catch(\Exception $e){
            DB::rollBack();
            Log::error('Unexpected error: ' . $e->getMessage());

            return response()->json([
                'success' => false,
                'message' => 'Unexpected error occurred while removing respondents into project.',
                'error' => $e->getMessage()
            ], 500);
        }
    }
}
