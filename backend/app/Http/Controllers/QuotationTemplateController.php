<?php

namespace App\Http\Controllers;

use App\Http\Requests\QuotationTemplateRequest;
use App\Models\Project;
use App\Services\QuotationTemplateService;
use App\Services\QuotationWorkflow;
use Illuminate\Http\JsonResponse;

class QuotationTemplateController extends Controller
{
    public function parse(QuotationTemplateRequest $request, int $projectId, QuotationTemplateService $template, QuotationWorkflow $workflow): JsonResponse
    {
        $versionId = $request->validated('version_id');

        // Changing the project type while editing asks for that type's form; anything else shows the version's own.
        $schema = $versionId
            ? $template->forVersion($workflow->find($projectId, (int) $versionId))
            : $template->forProject(Project::findOrFail($projectId), $request->validated('project_type'));

        return response()->json($schema);
    }
}
