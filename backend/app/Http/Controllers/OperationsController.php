<?php

namespace App\Http\Controllers;

use App\Http\Controllers\Traits\ApiResponse;
use App\Http\Requests\SaveOperationsRequest;
use App\Http\Resources\OperationsResource;
use App\Services\QuotationWorkflow;
use Illuminate\Http\JsonResponse;

class OperationsController extends Controller
{
    use ApiResponse;

    public function __construct(private readonly QuotationWorkflow $workflow)
    {
    }

    public function getOperations(int $projectId, int $versionId): JsonResponse
    {
        $operations = $this->workflow->find($projectId, $versionId)->operations;

        return $operations
            ? $this->success(new OperationsResource($operations), 'Successfully loaded operations.')
            : $this->success(null, 'No operations found.');
    }

    public function store(SaveOperationsRequest $request, int $projectId, int $versionId): JsonResponse
    {
        // The whole document is kept: the estimated cost travels in it next to the validated targets.
        $quotation = $this->workflow->saveOperations($projectId, $versionId, $request->user(), $request->input('data'));

        return $this->success(new OperationsResource($quotation->operations), 'Changes saved successfully.');
    }
}
