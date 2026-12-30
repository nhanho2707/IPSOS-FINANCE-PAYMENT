<?php

namespace App\Http\Resources;

use App\Models\Quotation;
use App\Models\QuotationFeedback;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class QuotationVersionResource extends JsonResource
{
    public const RELATIONS = ['project', 'creator', 'submittor', 'fmConfirmer', 'approver', 'feedbackEntries'];

    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'version' => $this->version,
            'status' => $this->status,
            'quotation_data' => $this->currentData(),
            'feedbacks' => (object) $this->feedbackEntries
                ->groupBy('section')
                ->map(fn ($thread) => $thread->map(fn (QuotationFeedback $entry) => $this->entry($entry))->values())
                ->all(),
            // The creator needs someone else to approve; the page uses this to explain it before a click is refused.
            'created_by_me' => $this->created_user_id === $request->user()?->id,
            'operations_locked' => $this->status === Quotation::STATUS_APPROVED,
            'created_user' => $this->person($this->creator),
            'created_at' => $this->created_at,
            'submitted_user' => $this->person($this->submittor),
            'submitted_at' => $this->submitted_at,
            'fm_confirmed_user' => $this->person($this->fmConfirmer),
            'fm_confirmed_at' => $this->fm_confirmed_at,
            'approved_user' => $this->person($this->approver),
            'approved_at' => $this->approved_at,
        ];
    }

    private function entry(QuotationFeedback $entry): array
    {
        return [
            'id' => $entry->id,
            'type' => $entry->type,
            'content' => $entry->content,
            'user_id' => $entry->user_id,
            'user_name' => $entry->user_name ?? '',
            'created_at' => $entry->created_at?->toIso8601String(),
        ] + ($entry->type === QuotationFeedback::TYPE_RESPONSE ? ['status' => $entry->status] : []);
    }

    private function person(?User $user): ?array
    {
        return $user ? ['id' => $user->id, 'name' => $user->name, 'email' => $user->email] : null;
    }
}
