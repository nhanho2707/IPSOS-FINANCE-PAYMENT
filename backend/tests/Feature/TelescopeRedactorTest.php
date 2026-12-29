<?php

namespace Tests\Feature;

use Illuminate\Database\QueryException;
use Laravel\Telescope\IncomingEntry;
use Laravel\Telescope\IncomingExceptionEntry;
use Laravel\Telescope\Telescope;
use Tests\TestCase;

class TelescopeRedactorTest extends TestCase
{
    private const LINK = 'https://v.gotit.vn/AbCd1234';

    public function test_a_voucher_link_is_not_kept(): void
    {
        $entry = $this->request('/api/project-management/projects/1/offline/respondents/7/voucher-qr', response: [
            'status_code' => 200,
            'data' => ['voucher_link' => self::LINK, 'qr_code' => 'data:image/png;base64,AbCd1234', 'amount' => 100000, 'expired_date' => null],
        ]);

        $this->assertStringNotContainsString('AbCd1234', json_encode($entry->content));
        // What helps to find a mistake stays.
        $this->assertSame(['status_code' => 200, 'data' => ['voucher_link' => '********', 'qr_code' => '********', 'amount' => 100000, 'expired_date' => null]], $entry->content['response']);

        // Looking a gift up answers with the link or the card code itself.
        $entry = $this->request('/api/project-management/gotit/check-transaction', ['token' => 'public.AbCd1234', 'transaction_id' => 'IPSOS_1'], ['status_code' => 900, 'data' => self::LINK]);
        $this->assertStringNotContainsString('AbCd1234', json_encode($entry->content));
        $this->assertSame('IPSOS_1', $entry->content['payload']['transaction_id']);
    }

    public function test_tokens_are_not_kept_wherever_they_are(): void
    {
        $login = $this->request('/api/login', ['email' => 'a@example.com', 'password' => 'S3cret!'], ['token' => '12|S3cret!', 'user' => ['name' => 'Nhan Ho']]);
        $list = $this->request('/api/project-management/projects/1/offline/respondents/show?page=1', response: ['data' => [['id' => 7, 'token' => 'public.S3cret!'], ['id' => 8, 'token' => null]]]);
        $query = $this->request('/api/project-management/project/verify_token?token=public.S3cret!&page=2');

        foreach ([$login, $list, $query] as $entry) {
            $this->assertStringNotContainsString('S3cret!', json_encode($entry->content));
        }

        $this->assertSame('Nhan Ho', $login->content['response']['user']['name']);
        $this->assertSame([['id' => 7, 'token' => '********'], ['id' => 8, 'token' => null]], $list->content['response']['data']);
        $this->assertSame('/api/project-management/project/verify_token?token=********&page=2', $query->content['uri']);
    }

    public function test_a_failed_query_is_kept_without_its_values(): void
    {
        $exception = new QueryException('mysql', 'update `project_gotit_voucher_transactions` set `voucher_link` = ? where `id` = ?', [self::LINK, 7], new \Exception('Server has gone away'));
        $this->assertStringContainsString(self::LINK, $exception->getMessage());

        $entry = $this->record(IncomingExceptionEntry::make($exception, ['message' => $exception->getMessage()])->type('exception'));

        $this->assertSame('Server has gone away (SQL: update `project_gotit_voucher_transactions` set `voucher_link` = ? where `id` = ?)', $entry->content['message']);
    }

    private function request(string $uri, array $payload = [], array|string $response = 'HTML Response'): IncomingEntry
    {
        return $this->record(IncomingEntry::make(['uri' => $uri, 'payload' => $payload, 'response' => $response, 'response_status' => 200])->type('request'));
    }

    // Through the filter of the provider, the way Telescope does it.
    private function record(IncomingEntry $entry): IncomingEntry
    {
        $this->assertTrue(collect(Telescope::$filterUsing)->every->__invoke($entry));

        return $entry;
    }
}
