<?php

namespace App\Services;

use Exception;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;

/**
 * Sends brandname SMS through the CMC Telecom gateway (API document 1.0, 30/01/2026).
 */
class APICMCObject
{
    private const BRAND_NAME = 'IPSOS';

    private const STATUS_SUCCESS = '1';

    // Used when the gateway answers with a code but no text.
    private const REASONS = [
        '-1' => 'Lỗi khác',
        '-2' => 'Sai tài khoản hoặc mật khẩu',
        '-3' => 'Sai định dạng số điện thoại',
        '-4' => 'Tin nhắn không hợp lệ hoặc quá dài',
        '-7' => 'Không đăng ký nhà mạng này',
        '-8' => 'Tin spam',
        '-9' => 'Brandname chưa đăng ký',
        '-10' => 'Tin có nội dung quảng cáo hoặc chứa từ khóa bị cấm',
        '-11' => 'Không hỗ trợ gửi tin có chứa ký tự Unicode (có dấu)',
        '-12' => 'Địa chỉ IP không được đăng ký gửi tin',
        '-13' => 'Nội dung tin nhắn hoặc Brandname có chứa ký tự đặc biệt',
        '-17' => 'Nội dung chưa đăng ký template',
        '-18' => 'Lỗi khi giải mã dữ liệu',
        '-19' => 'Số lượng tin nhắn vượt quá giới hạn trong tháng',
    ];

    public function __construct(private readonly ENVObject $envObject)
    {
    }

    /**
     * An answer from the gateway, accepted or refused, is returned; anything that leaves open whether the message
     * was sent (no connection, timeout, an unreadable answer) throws. It is never sent twice from here.
     *
     * @param string|null $id our transaction id, which CMC keeps with the message
     * @return array{status: string, statusDescription: string, countSms: int}
     */
    public function send_sms(string $phone_number, string $message, ?string $id = null): array
    {
        [$httpCode, $body] = $this->post([
            'user' => $this->envObject->cmcTelecomInfo['USERNAME'],
            'pass' => $this->envObject->cmcTelecomInfo['PASSWORD'],
            'phoneNumber' => $phone_number,
            'brandName' => self::BRAND_NAME,
            'message' => $message,
            'useUnicode' => false,
            'id' => $id,
        ]);

        $result = $this->readAnswer(json_decode($body, true));

        // Neither the message (it holds the card codes or the voucher link) nor the password may reach the log.
        Log::info('CMC SMS answer', [
            'environment' => $this->envObject->cmcTelecomEnvironment,
            'id' => $id,
            'http_code' => $httpCode,
        ] + ($result ?? ['status' => 'unreadable']));

        return $result ?? throw new Exception("CMC Telecom: unreadable answer (HTTP code {$httpCode})");
    }

    private function readAnswer(mixed $answer): ?array
    {
        if (!is_array($answer)) {
            return null;
        }

        $data = is_array($answer['data'] ?? null) ? $answer['data'] : [];

        // A refusal has no "data": the reason is in "code" and "message" next to "success".
        $status = $data['status'] ?? $answer['code'] ?? (($answer['success'] ?? null) === true ? self::STATUS_SUCCESS : null);

        if ($status === null && ($answer['success'] ?? null) !== false) {
            return null;
        }

        $status = (string) ($status ?? '-1');

        if (($answer['success'] ?? null) === false && $status === self::STATUS_SUCCESS) {
            $status = '-1';
        }

        $reason = $data['statusDescription'] ?? $answer['message'] ?? self::REASONS[$status] ?? 'Không rõ lý do';

        return [
            'status' => $status,
            'statusDescription' => $status === self::STATUS_SUCCESS ? (string) $reason : Str::limit((string) $reason, 200) . " [CMC {$status}]",
            'countSms' => (int) ($data['countSms'] ?? 0),
        ];
    }

    /**
     * Plain cURL on purpose: Telescope records the requests of Laravel's HTTP client, password and message included.
     *
     * @return array{int, string} HTTP code and body
     */
    private function post(array $data): array
    {
        $ch = curl_init(trim((string) $this->envObject->cmcTelecomUrl, '"'));

        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_POST => true,
            CURLOPT_HTTPHEADER => ['Content-Type: application/json'],
            CURLOPT_POSTFIELDS => json_encode($data),
            CURLOPT_CONNECTTIMEOUT => 10,
            CURLOPT_TIMEOUT => 30,
        ]);

        $body = curl_exec($ch);
        $error = curl_error($ch);
        $httpCode = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);

        if ($body === false) {
            throw new Exception('CMC Telecom: ' . $error);
        }

        return [$httpCode, $body];
    }
}
