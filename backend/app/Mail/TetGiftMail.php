<?php

namespace App\Mail;

use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Address;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Carbon;

class TetGiftMail extends Mailable
{
    use Queueable, SerializesModels;

    public function __construct(
        public string $recipientName,
        public string $voucherLink,
        public int $amount,
        public ?string $expiryDate = null,
        public ?string $supportContact = null,
        public string $senderName = 'Ipsos Việt Nam',
    ) {}

    public function envelope(): Envelope
    {
        return new Envelope(
            from: new Address(config('mail.from.address'), $this->senderName),
            subject: 'Lì xì Tết từ Ipsos: năm cũ đủ mẫu, năm mới đủ đầy',
        );
    }

    public function content(): Content
    {
        return new Content(
            view: 'emails.tet_gift',
            text: 'emails.tet_gift_text',
            with: [
                'amountText' => number_format($this->amount, 0, ',', '.') . "\u{00A0}đ",
                'expiryText' => $this->expiryDate ? Carbon::parse($this->expiryDate)->format('d/m/Y') : null,
                'wishes' => [
                    ['icon' => 'research', 'team' => 'Research', 'wish' => 'Pitch đâu thắng đó, báo cáo duyệt ngay.'],
                    ['icon' => 'fieldwork', 'team' => 'Fieldwork', 'wish' => 'Đủ quota trước hạn, đi đâu cũng thuận.'],
                    ['icon' => 'qc', 'team' => 'QC', 'wish' => 'Kiểm mẫu nào, đạt mẫu nấy.'],
                    ['icon' => 'data-processing', 'team' => 'Data Processing', 'wish' => 'Data sạch từ đầu, bảng nào cũng khớp.'],
                    ['icon' => 'finance', 'team' => 'Finance', 'wish' => 'Chứng từ về đủ, chốt sổ về sớm.'],
                    ['icon' => 'it', 'team' => 'IT', 'wish' => 'Hệ thống chạy êm, điện thoại nằm im.'],
                    ['icon' => 'admin', 'team' => 'Admin', 'wish' => 'Việc lớn việc nhỏ, việc nào cũng gọn.'],
                    ['icon' => 'everyone', 'team' => 'Tất cả mọi người', 'wish' => 'Sức khỏe và niềm vui đều tăng so với cùng kỳ năm trước.'],
                ],
            ],
        );
    }
}
