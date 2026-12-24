<?php

namespace App\Http\Controllers;

use App\Http\Requests\IndexNotificationRequest;
use App\Http\Resources\NotificationResource;
use App\Models\Notification;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Everything here is limited to the signed-in user's own notifications.
 */
class NotificationController extends Controller
{
    public function index(IndexNotificationRequest $request): JsonResponse
    {
        $page = $this->own($request)->latest('created_at')->latest('id')->paginate($request->integer('per_page', 20));

        return response()->json([
            'status_code' => 200,
            'message' => 'Successfully.',
            'data' => NotificationResource::collection($page->items()),
            'meta' => [
                'current_page' => $page->currentPage(),
                'last_page' => $page->lastPage(),
                'total' => $page->total(),
                'unread' => $this->own($request)->unread()->count(),
            ],
        ]);
    }

    public function countUnRead(Request $request): JsonResponse
    {
        return $this->unread($request);
    }

    public function markRead(Request $request, int $id): JsonResponse
    {
        $notification = $this->own($request)->find($id);

        if (!$notification) {
            return response()->json(['status_code' => 404, 'message' => 'Notification not found.'], 404);
        }

        if (!$notification->read_at) {
            $notification->update(['read_at' => now()]);
        }

        return $this->unread($request);
    }

    public function markAllRead(Request $request): JsonResponse
    {
        $this->own($request)->unread()->update(['read_at' => now()]);

        return $this->unread($request);
    }

    private function own(Request $request): Builder
    {
        return Notification::where('user_id', $request->user()->id);
    }

    private function unread(Request $request): JsonResponse
    {
        return response()->json([
            'status_code' => 200,
            'message' => 'Successfully.',
            'count' => $this->own($request)->unread()->count(),
        ]);
    }
}
