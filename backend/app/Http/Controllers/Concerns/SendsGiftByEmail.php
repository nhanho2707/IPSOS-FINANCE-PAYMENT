<?php

namespace App\Http\Controllers\Concerns;

use App\Constants\TransactionStatus;
use App\Mail\RespondentGiftMail;
use App\Models\ProjectRespondent;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;

trait SendsGiftByEmail
{
    /**
     * Refuses, before anything is bought, a gift that could not be sent by email. The address in the request
     * (survey links) replaces the stored one; an imported respondent already has theirs.
     */
    private function refuseUnlessEmailCanBeSent(ProjectRespondent $projectRespondent, ?string $deliveryMethod, ?string $email): ?JsonResponse
    {
        if ($deliveryMethod !== ProjectRespondent::DELIVERY_EMAIL) {
            return null;
        }

        if (blank($email) && blank($projectRespondent->email)) {
            return $this->emailRefusal(ProjectRespondent::ERROR_EMAIL_REQUIRED);
        }

        if (!RespondentGiftMail::canBeSent()) {
            Log::error('Gift by email refused: MAIL_MAILER is ' . config('mail.default'));

            return $this->emailRefusal(ProjectRespondent::ERROR_EMAIL_NOT_CONFIGURED);
        }

        if (filled($email)) {
            $projectRespondent->update(['email' => $email]);
        }

        return null;
    }

    private function sendGiftByEmail(ProjectRespondent $projectRespondent, RespondentGiftMail $mail, ?string $transactionId): JsonResponse
    {
        try {
            Mail::to($projectRespondent->email)->send($mail);
        } catch (\Throwable $e) {
            Log::error("Gift email failed for respondent {$projectRespondent->id}: " . $e->getMessage());

            $projectRespondent->updateStatus(ProjectRespondent::STATUS_RESPONDENT_GIFT_NOT_RECEIVED);

            return response()->json([
                'status_code' => 997,
                'transaction_id' => $transactionId,
                'message' => ProjectRespondent::ERROR_EMAIL_SEND_FAILED,
                'error' => ProjectRespondent::ERROR_EMAIL_SEND_FAILED,
            ], 400);
        }

        $projectRespondent->updateStatus(ProjectRespondent::STATUS_RESPONDENT_GIFT_RECEIVED);

        return response()->json([
            'status_code' => 900,
            'transaction_id' => $transactionId,
            'message' => TransactionStatus::SUCCESS,
        ]);
    }

    private function emailRefusal(string $message): JsonResponse
    {
        return response()->json(['status_code' => 906, 'message' => $message, 'error' => $message], 422);
    }
}
