<?php

namespace App\Http\Controllers;

use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Cache;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Auth;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\Response;
use App\Http\Resources\ProjectResource;
use App\Http\Resources\EmployeeResource;
use App\Models\User;
use App\Models\Project;
use App\Models\Quotation;
use App\Models\ProjectType;
use App\Models\Team;
use App\Models\Province;
use App\Models\ProjectUUID;
use App\Models\Employee;
use App\Models\ProjectEmployee;
use App\Models\ProjectRespondent;
use App\Models\ProjectProvince;
use App\Http\Requests\ProjectIndexRequest;
use App\Http\Requests\StoreProjectVinnetTokenRequest;
use App\Http\Requests\StoreProjectRequest;
use App\Http\Requests\CloneProjectRequest;
use App\Http\Requests\UpdateProjectRequest;
use App\Http\Requests\UpdateProjectStatusRequest;
use App\Http\Requests\UpdateProjectDisabledRequest;
use App\Http\Requests\ImportEmployeesRequest;
use App\Http\Requests\ImportProjectRespondentsRequest;
use App\Http\Requests\UpsertProjectPriceRequest;
use App\Http\Requests\ImportProjectPricesRequest;
use App\Http\Requests\DeleteProjectPriceRequest;
use App\Services\ProjectRespondentTokenService;
use App\Services\ProjectCloneService;
use Carbon\Carbon;

class ProjectController extends Controller
{
    private const PRICE_TYPE_GROUP_MAP = [
        'main' => ['price_main','price_main_1','price_main_2','price_main_3','price_main_4','price_main_5'],
        'booster' => ['price_boosters','price_boosters_1','price_boosters_2','price_boosters_3','price_boosters_4','price_boosters_5'],
        'non' => ['price_non','price_non_1','price_non_2','price_non_3','price_non_4','price_non_5']
    ];

    private const SAMPLE_SIZE_MAP = [
        'main'    => 'sample_size_main',
        'booster' => 'sample_size_boosters',
        'non'     => 'sample_size_non'
    ];

    public function show($projectId)
    {
        try
        {
            try
            {
                $project = Project::with(['projectDetails','projectTypes'])->findOrFail($projectId);
            }
            catch(\Exception $e)
            {
                Log::error('The project not found: ' . $e->getMessage());
                return response()->json([
                    'status_code' => Response::HTTP_NOT_FOUND, //404
                    'message' => 'The project not found'
                ], Response::HTTP_NOT_FOUND);
            }
            
            return response()->json([
                'status_code' => Response::HTTP_OK, //400
                'message' => 'Projects displayed successfully upon request',
                'data' => new ProjectResource($project)
            ], Response::HTTP_OK);
        }
        catch(\Exception $e)
        {
            Log::error("Project display fails. " . $e->getMessage());
            
            return response()->json([
                'status_code' => 500,
                'message' => 'Project display fails. ' . $e->getMessage(),
            ]);
        }
        
    }

    public function index(ProjectIndexRequest $request): JsonResponse
    {
        try{
            //Retrieve a value from the headers
            $showOnlyEnabled = $request->header('Show-Only-Enabled');

            //Get the values from the request
            $platform = $request->input('platform');
            $status = $request->input('status');
            
            $logged_in_user = Auth::user()->id;
            $role = Auth::user()->userDetails->role->name;
            
            //page = số trang | per_page = số dòng mỗi trang
            $perPage = $request->input('perPage', 10);

            $search = $request->input('searchTerm');
            $searchFromDate = $request->input('searchFromDate') ? Carbon::parse($request->input('searchFromDate')) : null;
            $searchToDate = $request->input('searchToDate') ? Carbon::parse($request->input('searchToDate')) : null;

            $query = Project::withCount([
                'projectRespondents as count_respondents' => function($q) {
                    $q->where('environment', 'live');
                },
                'projectEmployees as count_employees'
            ]);

            $query->withExists([
                'quotations as has_submitted_quotation' => function($q) {
                    $q->whereIn('status', ['submitted', 'fm_confirmed', 'approved']);
                },
                'quotations as has_approved_quotation' => function($q) {
                    $q->where('status', 'approved');
                }
            ]);

            if(!in_array($role, ['Admin','Finance'])){
                $query->whereHas('projectPermissions', function($q) use ($logged_in_user) {
                    $q->where('user_id', $logged_in_user);
                });
            };

            if(!in_array($role, ['Admin','Researcher','Field Manager'])){
                $query->whereHas('quotations', function($q) {
                    $q->whereIn('status', ['submitted', 'fm_confirmed', 'approved']);
                });
            }

            if($showOnlyEnabled)
            {
                $query->when($showOnlyEnabled, function($query, $showOnlyEnabled){
                    return $query->where('disabled', !$showOnlyEnabled);
                });
            }

            $query->when($platform, function($query, $platform){
                return $query->whereHas('projectDetails', function(Builder $query) use ($platform){
                    $query->where('platform', $platform);
                });
            });

            if($search){
                $query->where(function($q) use ($search){
                    $q->where('project_name', 'LIKE', "%$search%")
                        ->orWhere('internal_code', 'LIKE', "%$search%")
                        ->orWhereHas('projectDetails', function(Builder $qd) use ($search){
                            $qd->where('symphony', 'LIKE', "%$search%");
                        });  
                });
            }

            if($searchFromDate && $searchToDate){
                $query->when($searchFromDate && $searchToDate, function($q) use ($searchFromDate, $searchToDate){
                    return $q->whereHas('projectDetails', function(Builder $sub) use ($searchFromDate, $searchToDate){
                        $sub->whereBetween('planned_field_start', [
                            $searchFromDate,
                            $searchToDate
                        ]);
                    });
                });
            }

            // Counted before the status filter so every tab shows its own total for the current search and dates.
            $statusCounts = Project::statusCounts($query);

            if($status){
                $query->withStatus($status);
            }

            $query->orderByRaw("
                (
                    SELECT 
                        CASE project_details.status
                            WHEN 'on going' THEN 1
                            WHEN 'in coming' THEN 2
                            WHEN 'planned' THEN 3
                            WHEN 'on hold' THEN 4
                            WHEN 'completed' THEN 5
                            WHEN 'cancelled' THEN 6
                        END
                    FROM project_details
                    WHERE project_details.project_id = projects.id
                    LIMIT 1
                )
            ");
            
            $query->latest();

            //$projects = $query->get();
            // Laravel paginator
            $projects = $query->paginate($perPage);

            return response()->json([
                'status_code' => Response::HTTP_OK,
                'message' => 'List of projects requested successfully',
                'data' => ProjectResource::collection($projects),
                'meta' => [
                    'current_page' => $projects->currentPage(),
                    'per_page' => $projects->perPage(),
                    'total' => $projects->total(),
                    'last_page' => $projects->lastPage(),
                    'status_counts' => $statusCounts,
                ] 
            ], Response::HTTP_OK)
            ->header('Content-Type', 'application/json');
        } catch(\Exception $e){
            Log::error($e->getMessage());
            return response()->json([
                'status_code' => Response::HTTP_BAD_REQUEST, //400
                'message' => $e->getMessage(),
            ], Response::HTTP_BAD_REQUEST)
            ->header('Content-Type', 'application/json');
        }
    }

    public function store(Request $request)
    {
        try
        {
            //Decode JSON data
            $decodedRequest = $request->json()->all();

            Log::info('Decoded data: ' . json_encode($decodedRequest));

            // Validate the decoded data
            $validator = Validator::make($decodedRequest, (new StoreProjectRequest())->rules(), (new StoreProjectRequest())->messages());

            if ($validator->fails()) {
                Log::error($validator->errors());
                return response()->json([
                    'message' => $validator->errors()->first(),
                ], 422); // Unprocessable Entity
            }
            
            $validatedRequest = $validator->validated();
            
            try
            {
                DB::beginTransaction();

                $user = Auth::user();

                $project = Project::createWithInternalCode($validatedRequest['project_name']);

                $internalCode = $project->internal_code;

                $project->projectDetails()->create([
                    'created_user_id' => $user->id,
                    'platform' => strtolower($validatedRequest['platform']),
                    'planned_field_start' => $validatedRequest['planned_field_start'],
                    'planned_field_end' => $validatedRequest['planned_field_end']
                ]);

                $project->projectPermissions()->attach($user->id);

                $projectTypes = $validatedRequest['project_types'];
                
                // Attach the project types to the project (assuming a many-to-many relationship)
                $project->projectTypes()->attach($projectTypes);

                $teams = $validatedRequest['teams'];
                
                //Attach the teams to the project (assuming a many-to-many relationship)
                $project->teams()->attach($teams);

                $projectTypeItems = ProjectType::whereIn('id', $validatedRequest['project_types'])
                                                ->get()
                                                ->map(function($item) {
                                                    return [
                                                        'value' => $item->id,
                                                        'label' => $item->name
                                                    ];
                                                });

                Quotation::startVersion($project, [
                    'internal_code' => $internalCode,
                    'project_name' => $validatedRequest['project_name'],
                    'project_types' => $projectTypeItems->all(),
                    'platform' => strtolower($validatedRequest['platform']),
                    'planned_field_start' => $validatedRequest['planned_field_start'],
                    'planned_field_end' => $validatedRequest['planned_field_end']
                ], $user->id);
                
                DB::commit();
                
                Log::info('The project stored successfully.');

                Cache::forget('cati_projects');
                Cache::forget('metadata_projects');

                return response()->json([
                    'message' => 'The project stored successfully.',
                    'data' => new ProjectResource($project)
                ], 201);
            } 
            catch (\Exception $e)
            {
                DB::rollBack();
                
                Log::error('SQL Error: ' . $e->getMessage());

                if($e->getCode() === '23000' && str_contains($e->getMessage(), 'Duplicate entry')){
                    return response()->json([
                        'message' => 'The project already exists with the same internal code or a similar name. Please check again!',
                        'error' => $e->getMessage()
                    ], 409); // 409 Conflict
                }
                
                return response()->json([
                    'message' => 'Database error occurred while creating project.',
                    'error' => $e->getMessage()
                ], 500);
            }
        } catch(\Exception $e)
        {
            DB::rollBack();
            Log::error('Unexpected error: ' . $e->getMessage());

            return response()->json([
                'message' => 'Unexpected error occurred while creating project.',
                'error' => $e->getMessage()
            ], 500);
        }
    }

    public function cloneProject(CloneProjectRequest $request, $projectId, ProjectCloneService $cloneService): JsonResponse
    {
        $source = Project::with('projectDetails')->find($projectId);

        if (!$source) {
            return response()->json([
                'status_code' => Response::HTTP_NOT_FOUND,
                'message' => 'The project not found'
            ], Response::HTTP_NOT_FOUND);
        }

        if (!$source->projectDetails) {
            return response()->json([
                'status_code' => Response::HTTP_UNPROCESSABLE_ENTITY,
                'message' => Project::ERROR_PROJECT_DETAILS_NOT_CONFIGURED
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        $user = Auth::user();

        if ($user->userDetails?->role?->name !== 'Admin'
            && !$source->projectPermissions()->where('user_id', $user->id)->exists()) {
            return response()->json([
                'status_code' => Response::HTTP_FORBIDDEN,
                'message' => 'You do not have permission to clone this project.'
            ], Response::HTTP_FORBIDDEN);
        }

        try {
            $project = $cloneService->cloneProject($source, $user, $request->validated());
        } catch (\Exception $e) {
            Log::error('Project clone fails: ' . $e->getMessage());

            return response()->json([
                'status_code' => Response::HTTP_INTERNAL_SERVER_ERROR,
                'message' => 'Database error occurred while cloning project.',
                'error' => $e->getMessage()
            ], Response::HTTP_INTERNAL_SERVER_ERROR);
        }

        Cache::forget('cati_projects');
        Cache::forget('metadata_projects');

        return response()->json([
            'status_code' => Response::HTTP_CREATED,
            'message' => 'The project cloned successfully.',
            'data' => new ProjectResource($project)
        ], Response::HTTP_CREATED);
    }

    public function update(UpdateProjectRequest $request, $projectId): JsonResponse
    {
        try
        {
            $user = Auth::user();
            
            //Retrieve the project by its id
            try
            {
                $project = Project::findOrFail($projectId);

            } catch(\Exception $e){
                Log::error('The project not found: ' . $e->getMessage());
                return response()->json([
                    'status_code' => Response::HTTP_NOT_FOUND, //404
                    'message' => 'The project not found'
                ], Response::HTTP_NOT_FOUND);
            }

            if($user->id !== $project->projectDetails->created_user_id)
            {
                return response()->json([
                    'status_code' => 403, 
                    'message' => 'You do not have permission on this project. Please contact the admin for assistance.'
                ], 403);
            }

            $validatedRequest = $request->validated();
            
            $query = Project::where('internal_code', $validatedRequest['internal_code'])
                            ->where('project_name', $validatedRequest['project_name'])
                            ->where('id', '!=', $projectId);

            if($query->exists())
            {
                return response()->json(['status_code' => 401, 'message' => 'The combination of internal code and project name has already been taken.'], 401);
            }

            DB::beginTransaction();

            try
            {
                //Update project basic information
                $project->update($request->only([
                    'internal_code',
                    'project_name'
                ]));

                $project->projectDetails()->updateOrCreate([
                    'project_id' => $project->id,
                ], $request->only([
                    'symphony',
                    'job_number',
                    'planned_field_start',
                    'planned_field_end'
                ]));

                //Update project types (assuming a many-to-many relationship)
                $projectTypes = $validatedRequest['project_types'];
                $projectTypeIDs = ProjectType::whereIn('name', $projectTypes)->pluck('id');

                $project->projectTypes()->sync($projectTypeIDs);

                //Update teams (assuming a many-to-many relationship)
                $teams = $validatedRequest['teams'];
                $teamIds = Team::whereIn('name', $teams)->pluck('id');

                $project->teams()->sync($teamIds);

                //Update permissions
                $permissions = $validatedRequest['permissions'];
                $userIds = User::whereIn('email', $permissions)->pluck('id');

                foreach($userIds as $user_id) 
                {
                    $projectPermission = $project->projectPermissions()->where('user_id', $user_id)->first();

                    if(!$projectPermission)
                    {
                        $project->projectPermissions()->create([
                            'project_id' => $projectId,
                            'user_id' => $user_id
                        ]);
                    }
                }

                //Update provinces (assuming a many-to-many relationship)
                $provinceData = $request->input('provinces', []);

                foreach($provinceData as $provinceId => $provinceAttributes)
                {
                    $projectProvince = $project->projectProvinces()->where('province_id', $provinceId)->first();

                    if($projectProvince)
                    {
                        $projectProvince->update($provinceAttributes);
                    }
                    else
                    {
                        $project->projectProvinces()->create(array_merge(['province_id' => $provinceId], $provinceAttributes));
                    }
                }

                Cache::forget('cati.projects');
                Cache::forget("cati.filters.$projectId");

                DB::commit();
                
                Log::info('The project editted successfully.');
                return response()->json([
                    'status_code' => Response::HTTP_OK,
                    'message' => 'The project editted successfully.',
                    'data' => new ProjectResource($project) 
                ]);
            }
            catch(\Exception $e)
            {
                DB::rollBack();
                Log::error('An error occurred while updating the project: ' . $e->getMessage());
                throw new \Exception('An error occurred while updating the project');
            }
        }
        catch(\Exception $e)
        {
            Log::error('The project editting failed: ' . $e->getMessage());
            return response()->json([
                'status_code' => Response::HTTP_BAD_REQUEST, //400
                'message' => 'The project editting failed: ' . $e->getMessage()
            ], Response::HTTP_BAD_REQUEST);
        }
    }

    public function updateProjectInfo(Request $request, $projectId)
    {
        try
        {
            $request->validate([
                'internal_code' => 'required|string',
                'project_name'  => 'required|string',
                'symphony'      => 'nullable|string',
            ]);

            //Retrieve the project by its id
            try
            {
                $project = Project::findOrFail($projectId);

            } catch(\Exception $e){
                Log::error('The project not found: ' . $e->getMessage());
                return response()->json([
                    'status_code' => Response::HTTP_NOT_FOUND, //404
                    'message' => 'The project not found'
                ], Response::HTTP_NOT_FOUND);
            }

            $project->update([
                'internal_code' => $request->internal_code,
                'project_name'  => $request->project_name,
            ]);

            $project->projectDetails()->updateOrCreate(
                ['project_id' => $project->id],
                ['symphony'   => $request->symphony]
            );

            return response()->json([
                'status_code' => 200,
                'message' => 'The project updated successfully.',
                'data' => new ProjectResource($project) 
            ]);

        }catch(\Exception $e){
            Log::error('The project updating failed: ' . $e->getMessage());
            return response()->json([
                'status_code' => 400,
                'error' => 'The project updating failed: ' . $e->getMessage()
            ]);
        }
    }

    public function updateStatus(UpdateProjectStatusRequest $request, $projectId)
    {
        try
        {
            //Retrieve the project by its id
            try
            {
                $project = Project::findOrFail($projectId);

            } catch(\Exception $e){
                Log::error('The project not found: ' . $e->getMessage());
                return response()->json([
                    'status_code' => Response::HTTP_NOT_FOUND, //404
                    'message' => 'The project not found'
                ], Response::HTTP_NOT_FOUND);
            }

            //Validate and get the validated data from the request
            $validatedRequest = $request->validated();

            //Update the status in the project details
            $projectDetails = $project->projectDetails;

            if($projectDetails)
            {
                $projectDetails->update([
                    'status' => $validatedRequest['status']
                ]);
            }

            Cache::forget('cati.projects');
            Cache::forget("cati.filters.$projectId");

            Log::info('The project is updated successfully.');
            return response()->json([
                'status_code' => Response::HTTP_OK,
                'message' => 'The project is updated successfully.',
                'data' => new ProjectResource($project)
            ]);
        }
        catch (Exception $e)
        {
            Log::error('Updating failed: ' . $e->getMessage());
            return response()->json([
                'status_code' => Response::HTTP_BAD_REQUEST,
                'message' => 'Updating failed: ' . $e->getMessage()
            ], Response::HTTP_BAD_REQUEST);
        }
    }

    public function updateDisabled(UpdateProjectDisabledRequest $request, $projectId)
    {
        try
        {
            //Retrieve the project by its id
            try
            {
                $project = Project::findOrFail($projectId);

            } catch(\Exception $e){
                Log::error('The project not found: ' . $e->getMessage());
                return response()->json([
                    'status_code' => Response::HTTP_NOT_FOUND, //404
                    'message' => 'The project not found'
                ], Response::HTTP_NOT_FOUND);
            }
            
            //Validate and get the validated data from the request
            $validatedRequest = $request->validated();

            $project->update([
                'disabled' => $validatedRequest['disabled'],
            ]);

            Log::info('The project is disabled successfully.');
            return response()->json([
                'status_code' => Response::HTTP_OK,
                'message' => 'The project is disabled successfully.',
                'data' => $project
            ]);
        }
        catch(\Exception $e)
        {
            Log::error('The project disabling failed: ' . $e->getMessage());
            return response()->json([
                'status_code' => Response::HTTP_BAD_REQUEST,
                'message' => 'The project disabling failed: ' . $e->getMessage()
            ], Response::HTTP_BAD_REQUEST);
        }
    }

    public function removeProvinceFromProject(Request $request, $projectId, $provinceId)
    {
        //Retrieve the project by its id
        try
        {
            $project = Project::findOrFail($projectId);

        } 
        catch(\Exception $e)
        {
            Log::error('The project not found: ' . $e->getMessage());
            return response()->json([
                'status_code' => Response::HTTP_NOT_FOUND, //404
                'message' => 'The project not found'
            ], Response::HTTP_NOT_FOUND);
        }

        $user = Auth::user();

        if($user->id !== $project->projectDetails->created_user_id)
        {
            return response()->json(['status_code' => 403, 'message' => 'You do not have permission on this project. Please contact the admin for assistance.'], 403);
        }

        try
        {
            DB::beginTransaction();

            $projectProvince = $project->projectProvinces()->where('province_id', $provinceId)->first();

            if($projectProvince){
                //Delete the specific province
                $projectProvince->delete();
            } else {
                return response()->json(['status_code' => 404, 'message' => 'Province not found in this project.'], 404);
            }

            DB::commit();

            return response()->json([
                'status_code' => 404, 
                'message' => 'Province removed from this project successfully.',
                'data' => new ProjectResource($project)
            ], 404);
        }
        catch(\Exception $e)
        {
            DB::rollBack();

            Log::error('An error occurred while removing province from the project: ' . $e->getMessage());
            return response()->json([
                'status_code' => 500,
                'message' => 'An error occurred while removing province from the project: ' . $e->getMessage()
            ]);
        }
    }
    
    public function assignUsers(Request $request, $projectId)
    {
        try
        {
            $validated = $request->validate([
                'user_ids' => 'required|array',
                'user_ids.*' => 'required|integer|exists:users,id'
            ]);

            $userIds = $validated['user_ids'];

            $project = Project::with([
                'projectDetails.createdBy',
                'projectPermissions'
            ])->findOrFail($projectId);

            $creatorId = $project->projectDetails->createdBy->id;

            if(!in_array($creatorId, $userIds, true)){
                return response()->json([
                    'status_code' => 400,
                    'error' => 'Project creator cannot be removed from permissions.'
                ], 400);
            }

            $project->projectPermissions()->sync($userIds);

            $project->load('projectPermissions');

            return response()->json([
                'status_code' => 200,
                'message' => 'Users assigned successfully.',
                'data' => new ProjectResource($project)
            ]);

        } catch(Exception $e){
            Log::error('Assignment failed: ' . $e->getMessage());

            return response()->json([
                'status_code' => 400,
                'error' => 'Assignment failed: ' . $e->getMessage()
            ]);
        }
    }

    public function bulkAddEmployees(ImportEmployeesRequest $request, $projectId)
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
            
            try{
                $project = Project::findOrFail($projectId);
            } catch(\Exception $e){
                Log::error('The project not found: ' . $e->getMessage());

                return response()->json([
                    'status_code' => 404,
                    'message' => Project::STATUS_PROJECT_NOT_FOUND
                ]);
            }

            $employeeIdsRaw = explode(',', $request->employee_ids);

            $validIds = [];
            $invalidEmployeeIds = [];
            $existedEmployeeIds = [];
            $messages = [];

            foreach ($employeeIdsRaw as $item){
                $clear = trim($item);

                if($clear === '') continue;

                if(!preg_match('/^(([a-zA-Z]{2}))((\d{2,7}))$/', $clear)){
                    $invalidEmployeeIds[] = $clear;
                    continue;
                }

                $id = Employee::where('employee_id', $clear)->value('id');

                if(!$id){
                    $invalidEmployeeIds[] = $clear;
                    continue;
                }

                $existsInProject = $project->projectEmployees()
                                    ->where('employee_id', $id)
                                    ->exists();

                if($existsInProject){
                    $existedEmployeeIds[] = $clear;
                    continue;
                }

                $validIds[] = $id;
            }

            $countSuccess = 0;

            if(!empty($validIds)){
                DB::beginTransaction();
                
                foreach($validIds as $validId){
                    ProjectEmployee::create([
                        'project_id' => $projectId,
                        'employee_id' => $validId
                    ]);

                    $countSuccess++;
                }

                DB::commit();
            }

            if ($countSuccess > 0) {
                $messages[] = "$countSuccess employees added successfully.";
            }

            if (!empty($invalidEmployeeIds)) {
                $messages[] = "Invalid IDs: " . implode(', ', $invalidEmployeeIds);
            }

            if (!empty($existedEmployeeIds)) {
                $messages[] = "Already existed: " . implode(', ', $existedEmployeeIds);
            }

            return response()->json([
                'status_code' => 200,
                'message' => implode("<br/>", $messages),
                'validIds' => $countSuccess,
                'invalidEmployeeIds' => $invalidEmployeeIds,
                'existedEmployeeIds' => $existedEmployeeIds
            ]);

        } catch(\Exception $e)
        {
            DB::rollBack();
            Log::error('Unexpected error: ' . $e->getMessage());

            return response()->json([
                'message' => 'Unexpected error occurred while adding employees into project.',
                'error' => $e->getMessage()
            ], 500);
        }
    }

    public function bulkRemoveEmployee(Request $request, $projectId, $employeeId)
    {
        try{
            $logged_in_user = Auth::user()->id;

            if(!in_array(Auth::user()->userDetails->role->name, ['Admin', 'Scripter'])){
                
                return response()->json([
                    'status_code' => 403,
                    'message' => 'You do not have permission.'
                ]);
            }
            
            try{
                $project = Project::findOrFail($projectId);
            } catch(\Exception $e){
                Log::error('The project not found: ' . $e->getMessage());

                return response()->json([
                    'status_code' => 404,
                    'message' => Project::STATUS_PROJECT_NOT_FOUND
                ]);
            }

            $deleted = DB::table('project_employees')
                        ->where('project_id', $projectId)
                        ->where('employee_id', $employeeId)
                        ->delete();
                        
            if ($deleted === 0) {
                return response()->json([
                    'status_code' => 200,
                    'success' => false,
                    'message' => 'Employee not found in this project'
                ], 404);
            }

            return response()->json([
                'status_code' => 200,
                'success' => true,
                'message' => 'Employee removed successfully'
            ]);

        } catch(\Exception $e){
            DB::rollBack();
            Log::error('Unexpected error: ' . $e->getMessage());

            return response()->json([
                'message' => 'Unexpected error occurred while removing employee into project.',
                'error' => $e->getMessage()
            ], 500);
        }
    }

    public function getProjectPrices($projectId)
    {
        try {
            $rows = ProjectProvince::with('province')
                ->where('project_id', $projectId)
                ->get();

            $result = [];
            foreach ($rows as $row) {
                foreach (array_keys(self::PRICE_TYPE_GROUP_MAP) as $type) {
                    if($row[self::SAMPLE_SIZE_MAP[$type]] > 0){
                        $result[] = $this->formatProjectPriceRow($row, $type);
                    }
                }
            }

            return response()->json(['status_code' => 200, 'data' => $result]);
        } catch (\Exception $e) {
            Log::error('getProjectPrices failed: ' . $e->getMessage());
            return response()->json(['status_code' => 400, 'error' => $e->getMessage()], 400);
        }
    }

    public function upsertProjectPrice(UpsertProjectPriceRequest $request, $projectId)
    {
        try {
            if(!Project::whereKey($projectId)->exists()){
                return response()->json([
                    'status_code' => Response::HTTP_NOT_FOUND,
                    'message' => 'The project not found'
                ], Response::HTTP_NOT_FOUND);
            }

            $validated = $request->validated();
            $projectProvince = $this->saveProjectPrice($projectId, $validated);

            // Prices decide what respondents are paid, so it must be possible to see who set them.
            Log::info('Project price saved', ['project_id' => (int) $projectId, 'user_id' => $request->user()?->id] + $validated);

            return response()->json([
                'status_code' => Response::HTTP_OK,
                'message' => 'Lưu đơn giá thành công.',
                'data' => $this->formatProjectPriceRow($projectProvince->load('province'), $validated['price_type']),
            ]);
        } catch (\Exception $e) {
            Log::error('upsertProjectPrice failed: ' . $e->getMessage());
            return response()->json(['status_code' => 400, 'message' => $e->getMessage()], 400);
        }
    }

    public function importProjectPrices(ImportProjectPricesRequest $request, $projectId)
    {
        try {
            if(!Project::whereKey($projectId)->exists()){
                return response()->json([
                    'status_code' => Response::HTTP_NOT_FOUND,
                    'message' => 'The project not found'
                ], Response::HTTP_NOT_FOUND);
            }

            $prices = $request->validated()['prices'];

            DB::transaction(function () use ($prices, $projectId) {
                foreach ($prices as $price) {
                    $this->saveProjectPrice($projectId, $price);
                }
            });

            return response()->json([
                'status_code' => Response::HTTP_OK,
                'message' => 'Đã import ' . count($prices) . ' đơn giá.',
            ]);
        } catch (\Exception $e) {
            Log::error('importProjectPrices failed: ' . $e->getMessage());
            return response()->json(['status_code' => 400, 'message' => $e->getMessage()], 400);
        }
    }

    public function deleteProjectPrice(DeleteProjectPriceRequest $request, $projectId)
    {
        try {
            $validated = $request->validated();
            $type = $validated['price_type'];

            // The table lists a price type only while its sample size is above 0. The first price
            // column is reset to 0 rather than NULL because price_main is NOT NULL.
            $values = [self::SAMPLE_SIZE_MAP[$type] => 0];

            foreach (self::PRICE_TYPE_GROUP_MAP[$type] as $index => $column) {
                $values[$column] = $index === 0 ? 0 : null;
            }

            $updated = ProjectProvince::where('project_id', $projectId)
                ->where('province_id', $validated['province_id'])
                ->update($values);

            if($updated === 0){
                return response()->json([
                    'status_code' => Response::HTTP_NOT_FOUND,
                    'message' => 'Không tìm thấy đơn giá cần xoá.'
                ], Response::HTTP_NOT_FOUND);
            }

            return response()->json(['status_code' => Response::HTTP_OK, 'message' => 'Đã xoá đơn giá.']);
        } catch (\Exception $e) {
            Log::error('deleteProjectPrice failed: ' . $e->getMessage());
            return response()->json(['status_code' => 400, 'message' => $e->getMessage()], 400);
        }
    }

    private function saveProjectPrice($projectId, array $price): ProjectProvince
    {
        $type = $price['price_type'];

        $values = [self::SAMPLE_SIZE_MAP[$type] => $price['sample_size']];

        foreach (self::PRICE_TYPE_GROUP_MAP[$type] as $index => $column) {
            $field = $index === 0 ? 'price' : 'price_' . $index;
            $values[$column] = $price[$field] ?? null;
        }

        // sample_size_main and price_main are NOT NULL, so a province added with only a
        // booster/non price still needs zeros there.
        $projectProvince = ProjectProvince::firstOrNew(
            ['project_id' => $projectId, 'province_id' => $price['province_id']],
            ['sample_size_main' => 0, 'price_main' => 0]
        );

        $projectProvince->fill($values)->save();

        return $projectProvince;
    }

    private function formatProjectPriceRow(ProjectProvince $row, string $type): array
    {
        $columns = self::PRICE_TYPE_GROUP_MAP[$type];

        return [
            'province_id'   => $row->province_id,
            'province_name' => $row->province->name ?? '',
            'price_type'    => $type,
            'sample_size'   => $row[self::SAMPLE_SIZE_MAP[$type]],
            'price'         => (float) $row[$columns[0]],
            'price_1'       => (float) $row[$columns[1]],
            'price_2'       => (float) $row[$columns[2]],
            'price_3'       => (float) $row[$columns[3]],
            'price_4'       => (float) $row[$columns[4]],
            'price_5'       => (float) $row[$columns[5]],
        ];
    }
}
