<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;
use App\Models\ProjectRespondent;

class ProjectRespondentResource extends JsonResource
{
    /**
     * Transform the resource into an array.
     *
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'respondent_id' => $this->respondent_id,
            'shell_chainid' => $this->shell_chainid,
            'province_name' => $this->province?->name,
            'employee_id' => $this->employee?->employee_id,
            'employee_name' => $this->employee
                ? trim($this->employee->first_name . ' ' . $this->employee->last_name)
                : null,
            'respondent_phone_number' => $this->respondent_phone_number,
            'phone_number' => $this->phone_number,
            'email' => $this->email,
            'status_label' => $this->status,
            'status' => ProjectRespondent::giftStatus($this->status),
            'environment' => $this->currentEnvironment(),
            'token' => $this->token?->token_public . '.' . $this->token?->batch_id,
            'channel' => $this->channel,
            'delivery_method' => $this->delivery_method,
            'note' => $this->gift_note,
            'created_by' => $this->creator?->name,
            'created_at' => $this->created_at?->toIso8601String(),
            'edited_by' => $this->editor?->name,
            'edited_at' => $this->edited_at?->toIso8601String(),
            'can_edit' => $this->isEditableGift(),
            'can_show_qr' => $this->canShowVoucherQr(),
            // A province without prices must not take the whole list down.
            'price_level' => rescue(fn () => $this->giftAmount(), 0, false)
        ];
    }


}
