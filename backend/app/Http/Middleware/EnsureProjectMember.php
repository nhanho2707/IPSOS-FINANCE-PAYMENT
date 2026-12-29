<?php

namespace App\Http\Middleware;

use App\Models\Project;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Lets through Admins and users assigned to the project in the {projectId} of the route.
 */
class EnsureProjectMember
{
    public function handle(Request $request, Closure $next): Response
    {
        $project = Project::find($request->route('projectId'));

        if (!$project) {
            return response()->json(['status_code' => 404, 'message' => 'Project not found.'], 404);
        }

        $user = $request->user();

        if (!$user->userDetails?->hasAnyRole(['Admin']) && !$project->projectPermissions()->whereKey($user->id)->exists()) {
            return response()->json(['status_code' => 403, 'message' => 'You are not assigned to this project.'], 403);
        }

        return $next($request);
    }
}
