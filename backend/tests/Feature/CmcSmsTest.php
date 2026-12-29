<?php

namespace Tests\Feature;

use App\Services\APICMCObject;
use App\Services\ENVObject;
use Illuminate\Support\Facades\Log;
use Mockery;
use Tests\TestCase;

class CmcSmsTest extends TestCase
{
    private static $server;
    private static int $port;
    private static string $dir;

    public static function setUpBeforeClass(): void
    {
        // Answers with what the test put in answer.json and keeps the request it got.
        self::$dir = sys_get_temp_dir() . '/cmc_' . bin2hex(random_bytes(4));
        mkdir(self::$dir);
        file_put_contents(self::$dir . '/router.php', '<?php file_put_contents(__DIR__ . "/request.json", file_get_contents("php://input"));'
            . '$answer = json_decode(file_get_contents(__DIR__ . "/answer.json"), true); http_response_code($answer["code"]); echo $answer["body"];');

        self::$port = 19000 + random_int(0, 999);
        self::$server = proc_open([PHP_BINARY, '-S', '127.0.0.1:' . self::$port, self::$dir . '/router.php'], [1 => ['file', '/dev/null', 'w'], 2 => ['file', '/dev/null', 'w']], $pipes);
        for ($i = 0; $i < 50 && !@fsockopen('127.0.0.1', self::$port); $i++) {
            usleep(100_000);
        }
    }

    public static function tearDownAfterClass(): void
    {
        proc_terminate(self::$server);
        proc_close(self::$server);
        array_map('unlink', glob(self::$dir . '/*'));
        rmdir(self::$dir);
    }

    public function test_the_request_follows_the_document_and_a_sent_message_is_counted(): void
    {
        Log::spy();

        $result = $this->send(200, ['success' => true, 'message' => 'OK', 'data' => [
            'brandName' => 'IPSOS', 'phoneNumber' => '84903412887', 'message' => 'Mo qua tai: https://v.gotit.vn/AbCd1234', 'status' => '1',
            'statusDescription' => 'Success', 'messageId' => 'IPSOS_ref-1', 'telco' => 'VMS', 'countSms' => 2,
        ]]);

        $this->assertSame(['status' => '1', 'statusDescription' => 'Success', 'countSms' => 2], $result);
        $this->assertSame([
            'user' => 'ipsos', 'pass' => 'cmc-password', 'phoneNumber' => '0903412887', 'brandName' => 'IPSOS',
            'message' => 'Mo qua tai: https://v.gotit.vn/AbCd1234', 'useUnicode' => false, 'id' => 'IPSOS_ref-1',
        ], json_decode(file_get_contents(self::$dir . '/request.json'), true));

        Log::shouldHaveReceived('info')->once()->withArgs(function ($message, $context) {
            $logged = $message . json_encode($context);

            return !str_contains($logged, 'AbCd1234') && !str_contains($logged, 'cmc-password') && $context['id'] === 'IPSOS_ref-1';
        });
    }

    public function test_a_refusal_keeps_the_reason_whatever_the_http_code(): void
    {
        $this->assertSame(['status' => '-2', 'statusDescription' => 'Sai mật khẩu [CMC -2]', 'countSms' => 0],
            $this->send(200, ['success' => false, 'code' => '-2', 'message' => 'Sai mật khẩu']));
        $this->assertSame('Địa chỉ IP không được đăng ký gửi tin [CMC -12]', $this->send(403, ['success' => false, 'code' => -12])['statusDescription']);
        $this->assertSame('-8', $this->send(200, ['success' => true, 'data' => ['status' => '-8', 'statusDescription' => 'Spam']])['status']);
        $this->assertNotSame('1', $this->send(200, ['success' => false])['status']);
    }

    public function test_an_answer_that_says_nothing_is_an_error_not_a_sent_message(): void
    {
        foreach ([[502, 'Bad gateway'], [200, []], [200, 'OK']] as [$code, $body]) {
            try {
                $this->send($code, $body);
                $this->fail('Expected an exception');
            } catch (\Exception $e) {
                $this->assertStringContainsString("HTTP code {$code}", $e->getMessage());
            }
        }

        $this->expectExceptionMessage('CMC Telecom:');
        $this->gateway('http://127.0.0.1:1')->send_sms('0903412887', 'Xin chao');
    }

    private function send(int $httpCode, array|string $body): array
    {
        file_put_contents(self::$dir . '/answer.json', json_encode(['code' => $httpCode, 'body' => is_string($body) ? $body : json_encode($body)]));

        return $this->gateway('http://127.0.0.1:' . self::$port)->send_sms('0903412887', 'Mo qua tai: https://v.gotit.vn/AbCd1234', 'IPSOS_ref-1');
    }

    private function gateway(string $url): APICMCObject
    {
        $env = Mockery::mock(ENVObject::class);
        $env->cmcTelecomEnvironment = 'staging';
        $env->cmcTelecomUrl = $url;
        $env->cmcTelecomInfo = ['USERNAME' => 'ipsos', 'PASSWORD' => 'cmc-password'];

        return new APICMCObject($env);
    }
}
