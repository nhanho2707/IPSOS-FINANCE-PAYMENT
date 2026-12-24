<?php

namespace App\Http\Controllers;

use App\Http\Requests\SaveQuotationRequest;
use App\Http\Requests\StoreQuotationFeedbackRequest;
use App\Http\Requests\StoreQuotationFeedbackResponseRequest;
use App\Http\Requests\WithdrawQuotationRequest;
use App\Http\Resources\ProjectResource;
use App\Http\Resources\QuotationEventResource;
use App\Http\Resources\QuotationVersionResource;
use App\Models\Project;
use App\Models\Quotation;
use App\Models\QuotationEvent;
use App\Services\QuotationWorkflow;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class QuotationController extends Controller
{
    public function __construct(private readonly QuotationWorkflow $workflow)
    {
    }

    public function getQuotationVersions(Request $request, int $projectId): JsonResponse
    {
        $project = Project::findOrFail($projectId);

        $versions = $project->quotations()
            ->with(QuotationVersionResource::RELATIONS)
            ->when(!$this->seesDrafts($request), fn ($query) => $query->whereNotIn('status', Quotation::EDITABLE_STATUSES))
            ->orderByDesc('version')
            ->get();

        return response()->json([
            'status_code' => 200,
            'project' => new ProjectResource($project),
            'versions' => QuotationVersionResource::collection($versions),
        ]);
    }

    public function events(Request $request, int $projectId): JsonResponse
    {
        $events = QuotationEvent::with('user')
            ->where('project_id', $projectId)
            ->latest('created_at')
            ->latest('id')
            ->get();

        return response()->json([
            'status_code' => 200,
            'message' => 'Successful.',
            'data' => QuotationEventResource::collection($events),
        ]);
    }

    public function store(SaveQuotationRequest $request, int $projectId): JsonResponse
    {
        $quotation = $this->workflow->create($projectId, $request->validated('data'), $request->user());

        return $this->version($quotation, 'The quotation stored successfully.', 'quotation');
    }

    public function cloneVersion(Request $request, int $projectId, int $versionId): JsonResponse
    {
        $quotation = $this->workflow->copy($projectId, $versionId, $request->user());

        return $this->version($quotation, "Cloned to version {$quotation->version}");
    }

    public function update(SaveQuotationRequest $request, int $projectId, int $versionId): JsonResponse
    {
        $quotation = $this->workflow->saveDraft($projectId, $versionId, $request->validated('data'), $request->user());

        return $this->version($quotation, 'The quotation updated successfully.', 'quotation');
    }

    public function destroy(Request $request, int $projectId, int $versionId): JsonResponse
    {
        $version = $this->workflow->delete($projectId, $versionId, $request->user());

        return response()->json([
            'status_code' => 200,
            'message' => "Draft version {$version} deleted successfully.",
        ]);
    }

    public function submit(Request $request, int $projectId, int $versionId): JsonResponse
    {
        return $this->version(
            $this->workflow->submit($projectId, $versionId, $request->user()),
            'The quotation submitted successfully.'
        );
    }

    public function confirmFm(Request $request, int $projectId, int $versionId): JsonResponse
    {
        return $this->version(
            $this->workflow->confirmFm($projectId, $versionId, $request->user()),
            'FM review confirmed successfully.'
        );
    }

    public function approve(Request $request, int $projectId, int $versionId): JsonResponse
    {
        return $this->version(
            $this->workflow->approve($projectId, $versionId, $request->user()),
            'The quotation approved successfully.'
        );
    }

    public function withdraw(WithdrawQuotationRequest $request, int $projectId, int $versionId): JsonResponse
    {
        return $this->version(
            $this->workflow->withdraw($projectId, $versionId, $request->user(), $request->validated('reason')),
            'The quotation withdrawn successfully.'
        );
    }

    public function saveFeedback(StoreQuotationFeedbackRequest $request, int $projectId, int $versionId): JsonResponse
    {
        return $this->version(
            $this->workflow->addFeedback($projectId, $versionId, $request->user(), $request->validated('section'), $request->validated('content')),
            'Feedback saved.'
        );
    }

    public function saveFeedbackResponse(StoreQuotationFeedbackResponseRequest $request, int $projectId, int $versionId): JsonResponse
    {
        return $this->version(
            $this->workflow->respond(
                $projectId,
                $versionId,
                $request->user(),
                $request->validated('section'),
                $request->validated('status'),
                $request->validated('content')
            ),
            'Response saved.'
        );
    }

    private function seesDrafts(Request $request): bool
    {
        return (bool) $request->user()->userDetails?->hasAnyRole(QuotationWorkflow::EDITOR_ROLES);
    }

    private function version(Quotation $quotation, string $message, string $key = 'data'): JsonResponse
    {
        return response()->json([
            'status_code' => 200,
            $key => new QuotationVersionResource($quotation->load(QuotationVersionResource::RELATIONS)),
            'message' => $message,
        ]);
    }
}
