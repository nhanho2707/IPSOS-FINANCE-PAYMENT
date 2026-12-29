<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class VoucherQrViewResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'opened_by' => $this->user?->name,
            'opened_at' => $this->created_at?->toIso8601String(),
            'ip_address' => $this->ip_address,
            'result' => $this->result,
            'reason' => $this->reason,
            // In the list over several vouchers; next to a voucher it is clear which one is meant.
            $this->mergeWhen($this->relationLoaded('voucher'), fn () => [
                'order_code' => $this->voucher->transaction_ref_id,
                'amount' => (int) $this->voucher->voucher_value,
                'respondent_id' => $this->voucher->respondent?->respondent_id,
                'project_code' => $this->voucher->respondent?->project?->internal_code,
                'project_name' => $this->voucher->respondent?->project?->project_name,
            ]),
        ];
    }
}
