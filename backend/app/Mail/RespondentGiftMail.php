<?php

namespace App\Mail;

use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Queue\SerializesModels;

/**
 * A respondent's gift: a GotIt voucher link, or the codes of Vinnet cards.
 */
class RespondentGiftMail extends Mailable
{
    use Queueable, SerializesModels;

    /**
     * @param list<array{value: int, code: ?string, serial: ?string, expiry: ?string}> $cards
     */
    public function __construct(
        public int $amount,
        public ?string $voucherLink = null,
        public ?string $expiry = null,
        public array $cards = [],
    ) {
    }

    /**
     * The "log" mailer would write the voucher into laravel.log and report the gift as sent.
     */
    public static function canBeSent(): bool
    {
        return !in_array(config('mail.default'), [null, 'log', 'array'], true);
    }

    public function build(): self
    {
        return $this->subject('Quà cảm ơn từ Ipsos')->markdown('emails.respondent_gift');
    }
}
