<?php

namespace Tests\Feature;

use App\Mail\TetGiftMail;
use Tests\TestCase;

class TetGiftMailTest extends TestCase
{
    public function test_it_shows_the_recipient_their_voucher(): void
    {
        config(['mail.from.address' => 'gift@example.com']);

        $mail = new TetGiftMail(
            recipientName: 'Nguyễn Minh Anh',
            voucherLink: 'https://voucher.example.com/v?a=1&b=2',
            amount: 1500000,
            expiryDate: '2027-12-01',
            supportContact: 'support@example.com',
            senderName: 'Công Đoàn Ipsos Việt Nam',
        );

        $mail->assertFrom('gift@example.com', 'Công Đoàn Ipsos Việt Nam');
        $mail->assertSeeInHtml('Nguyễn Minh Anh');
        $mail->assertSeeInHtml("1.500.000\u{00A0}đ");
        $mail->assertSeeInHtml('hạn dùng đến 01/12/2027');
        $mail->assertSeeInHtml('support@example.com');
        $mail->assertSeeInHtml('<a href="https://voucher.example.com/v?a=1&amp;b=2"', false);

        $mail->assertSeeInText('Nguyễn Minh Anh');
        $mail->assertSeeInText("1.500.000\u{00A0}đ");
        $mail->assertSeeInText('https://voucher.example.com/v?a=1&b=2');
    }

    public function test_it_leaves_out_expiry_and_support_when_they_are_not_given(): void
    {
        $mail = new TetGiftMail('Nguyễn Minh Anh', 'https://voucher.example.com/v', 500000);

        $mail->assertDontSeeInHtml('hạn dùng');
        $mail->assertDontSeeInHtml('Cần hỗ trợ');
        $mail->assertDontSeeInText('hạn dùng');
        $mail->assertDontSeeInText('Cần hỗ trợ');
    }

    public function test_every_picture_is_embedded_in_the_message(): void
    {
        $html = (new TetGiftMail('Nguyễn Minh Anh', 'https://voucher.example.com/v', 500000))->render();

        preg_match_all('/<img src="([^"]{0,22})/', $html, $sources);

        $this->assertNotEmpty($sources[1]);
        $this->assertSame(['data:image/png;base64,'], array_values(array_unique($sources[1])));
    }
}
