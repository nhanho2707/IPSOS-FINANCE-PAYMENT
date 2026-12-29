<?php

namespace App\Http\Resources;

use App\Models\ProjectGotItVoucherTransaction;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * A GotIt voucher as Finance follows it. The link and the code are left out: they are as good as money.
 */
class GotItVoucherResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        $phone = (string) $this->respondent?->phone_number;

        return [
            'id' => $this->id,
            'transaction_id' => $this->transaction_ref_id,
            'serial' => $this->voucher_serial_group ?? $this->voucher_serial,
            'amount' => (float) $this->amount,
            'status' => $this->voucher_status === ProjectGotItVoucherTransaction::STATUS_VOUCHER_SUCCESS ? 'success' : 'cancelled',
            'status_text' => $this->voucher_status,
            'cancelled_on' => $this->cancelled_on?->toDateString(),
            'cancelled_by' => $this->cancelledBy?->name,
            'cancel_note' => $this->cancel_note,
            'respondent_id' => $this->respondent?->respondent_id,
            'phone_number' => strlen($phone) > 6 ? substr($phone, 0, 3) . '****' . substr($phone, -3) : $phone,
            'project_code' => $this->respondent?->project?->internal_code,
            'project_name' => $this->respondent?->project?->project_name,
            'created_at' => $this->created_at?->toIso8601String(),
        ];
    }
}
