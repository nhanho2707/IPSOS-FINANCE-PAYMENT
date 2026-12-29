<?php

namespace App\Services;

use Illuminate\Database\QueryException;
use Laravel\Telescope\IncomingEntry;

/**
 * Telescope stores whole requests and answers, and with APP_ENV=local it shows them without a login. Whatever opens
 * a gift or an account is taken out before an entry is kept, in every environment.
 */
class TelescopeRedactor
{
    private const MASK = '********';

    private const SECRET_KEYS = [
        'password',
        'password_confirmation',
        'current_password',
        // Of accounts, respondents and custom vouchers.
        'token',
        'remember_token',
        // Survey and gift links carry a respondent token or the key of the project.
        'link',
        'url',
        'voucher_link',
        'voucher_link_code',
        'voucher_link_group',
        'voucher_link_code_group',
        'voucher_code',
        'card_pin_code',
        'qr',
        'qr_code',
    ];

    public function redact(IncomingEntry $entry): void
    {
        if ($entry->isRequest()) {
            $entry->content['uri'] = $this->hideInQuery((string) ($entry->content['uri'] ?? ''));
            $entry->content['payload'] = $this->hide($entry->content['payload'] ?? null);
            $entry->content['response'] = $this->hide($entry->content['response'] ?? null);
        }

        // The message of a failed query repeats the values it was called with, voucher links and card codes included.
        if ($entry->isException() && $entry->exception instanceof QueryException) {
            $entry->content['message'] = "{$entry->exception->getPrevious()?->getMessage()} (SQL: {$entry->exception->getSql()})";
        }
    }

    private function hide(mixed $value): mixed
    {
        if (!is_array($value)) {
            return $value;
        }

        foreach ($value as $key => $item) {
            // Looking a gift up answers with the voucher link or the card code as plain text in "data".
            $secret = in_array(strtolower((string) $key), self::SECRET_KEYS, true) || ($key === 'data' && is_string($item));

            $value[$key] = $secret && $item !== null ? self::MASK : $this->hide($item);
        }

        return $value;
    }

    private function hideInQuery(string $uri): string
    {
        return preg_replace('/([?&](?:' . implode('|', self::SECRET_KEYS) . ')=)[^&#]*/i', '$1' . self::MASK, $uri);
    }
}
