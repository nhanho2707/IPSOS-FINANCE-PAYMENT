<?php

namespace Tests\Feature;

use App\Constants\TransactionStatus;
use App\Mail\RespondentGiftMail;
use App\Exports\GiftRecipientsExport;
use App\Models\Project;
use App\Models\ProjectGotItVoucherTransaction;
use App\Models\ProjectRespondent;
use App\Models\User;
use App\Services\APICMCObject;
use App\Services\APIObject;
use App\Services\VinnetService;
use Illuminate\Database\Query\Builder;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Schema;
use Illuminate\Testing\TestResponse;
use Laravel\Sanctum\Sanctum;
use Mockery;
use Tests\TestCase;

class GiftImportTest extends TestCase
{
    private const LINK = 'https://v.gotit.vn/AbCd1234';

    protected function setUp(): void
    {
        parent::setUp();

        config([
            'database.default' => 'sqlite',
            'database.connections.sqlite.database' => ':memory:',
            'mail.default' => 'smtp',
            'voucher_qr.enabled' => true,
        ]);
        DB::purge('sqlite');
        Mail::fake();

        $tables = [
            'roles' => fn (Blueprint $t) => [$t->string('name')],
            'users' => fn (Blueprint $t) => [$t->string('name'), $t->string('email'), $t->string('password'), $t->boolean('is_active')->default(true)],
            'user_details' => fn (Blueprint $t) => [$t->foreignId('user_id'), $t->foreignId('role_id')],
            'projects' => fn (Blueprint $t) => [$t->string('internal_code'), $t->string('project_name')],
            'project_details' => fn (Blueprint $t) => [$t->foreignId('project_id'), $t->string('status')],
            'provinces' => fn (Blueprint $t) => [$t->string('name')],
            'project_provinces' => fn (Blueprint $t) => [$t->foreignId('project_id'), $t->foreignId('province_id'), $t->integer('price_main')->nullable()],
            'employees' => fn (Blueprint $t) => [$t->string('employee_id'), $t->string('first_name')->nullable(), $t->string('last_name')->nullable()],
            'project_respondents' => fn (Blueprint $t) => [
                $t->foreignId('project_id'), $t->string('shell_chainid'), $t->string('respondent_id'), $t->foreignId('employee_id')->nullable(), $t->foreignId('province_id')->nullable(),
                $t->dateTime('interview_start'), $t->dateTime('interview_end'), $t->string('respondent_phone_number'), $t->string('phone_number')->nullable(),
                $t->string('service_type')->nullable(), $t->string('service_code')->nullable(), $t->string('reject_message')->nullable(), $t->string('channel'),
                $t->string('price_level')->nullable(), $t->string('status'), $t->unique(['project_id', 'respondent_id']),
            ],
            'project_respondent_tokens' => fn (Blueprint $t) => [
                $t->foreignId('project_respondent_id'), $t->string('token_public'), $t->string('token_hash'), $t->integer('attempts')->default(0),
                $t->timestamp('expires_at')->nullable(), $t->string('status')->default('active'), $t->string('batch_id')->nullable(),
            ],
            'project_gotit_voucher_transactions' => fn (Blueprint $t) => array_merge(
                [$t->foreignId('project_respondent_id'), $t->integer('transaction_ref_id_order')->nullable(), $t->double('amount')->default(0), $t->double('voucher_value')->default(0)],
                array_map(fn ($name) => $t->string($name)->nullable(), [
                    'transaction_ref_id', 'expiry_date', 'order_name', 'voucher_code', 'voucher_link', 'voucher_link_code', 'voucher_serial', 'voucher_expired_date', 'voucher_product_id',
                    'voucher_price_id', 'voucher_status', 'voucher_link_group', 'voucher_link_code_group', 'voucher_serial_group',
                ]),
            ),
            'project_gotit_sms_transactions' => fn (Blueprint $t) => [$t->foreignId('voucher_transaction_id'), $t->string('transaction_ref_id')->nullable(), $t->string('sms_status')->nullable(), $t->integer('sms_count')->nullable()],
            'project_vinnet_transactions' => fn (Blueprint $t) => array_merge(
                [$t->foreignId('project_respondent_id'), $t->integer('vinnet_token_order')->nullable(), $t->double('total_amt')->default(0), $t->double('commission')->default(0), $t->double('discount')->default(0), $t->double('payment_amt')->default(0)],
                array_map(fn ($name) => $t->string($name)->nullable(), [
                    'vinnet_serviceitems_requuid', 'vinnet_payservice_requuid', 'vinnet_token_requuid', 'vinnet_token', 'vinnet_token_status', 'vinnet_token_message',
                    'card_serial_no', 'card_pin_code', 'card_expiry_date', 'recipient_type',
                ]),
            ),
        ];

        foreach ($tables as $name => $columns) {
            Schema::create($name, function (Blueprint $table) use ($columns) {
                $table->id();
                $columns($table);
                $table->timestamps();
            });
        }

        (require database_path('migrations/2026_12_22_000005_let_project_respondents_carry_their_own_gift.php'))->up();
        (require database_path('migrations/2026_12_24_000002_add_authors_and_note_to_project_respondents_table.php'))->up();
        (require database_path('migrations/2026_12_29_000001_create_voucher_qr_views_table.php'))->up();

        DB::table('roles')->insert([['id' => 1, 'name' => 'Admin'], ['id' => 2, 'name' => 'Researcher']]);
        DB::table('users')->insert([['id' => 1, 'name' => 'Nhan Ho', 'email' => 'a@example.com', 'password' => 'x'], ['id' => 2, 'name' => 'Quang Le', 'email' => 'b@example.com', 'password' => 'x']]);
        DB::table('user_details')->insert([['user_id' => 1, 'role_id' => 1], ['user_id' => 2, 'role_id' => 2]]);
        DB::table('projects')->insert([['id' => 1, 'internal_code' => 'VN2604', 'project_name' => 'BHT'], ['id' => 2, 'internal_code' => 'VN2605', 'project_name' => 'OTHER']]);
        DB::table('project_details')->insert([['project_id' => 1, 'status' => Project::STATUS_ON_GOING], ['project_id' => 2, 'status' => Project::STATUS_ON_GOING]]);
        DB::table('provinces')->insert(['id' => 1, 'name' => 'Hà Nội']);
        DB::table('project_provinces')->insert(['project_id' => 1, 'province_id' => 1, 'price_main' => 50000]);
        DB::table('employees')->insert(['id' => 1, 'employee_id' => 'HN001']);

        Sanctum::actingAs(User::findOrFail(1));
    }

    public function test_a_phone_number_an_amount_a_channel_and_a_delivery_method_are_enough(): void
    {
        $this->import([
            ['phone_number' => '903412887', 'price_level' => '100000', 'channel' => 'GotIt', 'delivery_method' => 'QR'],
            ['phone_number' => '+84 912 556 201', 'price_level' => '50.000 đ', 'channel' => 'vinnet', 'delivery_method' => 'sms'],
            ['phone_number' => '0987654321', 'price_level' => '200,000', 'channel' => 'gotit', 'delivery_method' => 'email', 'email' => 'an@example.com'],
            ['phone_number' => '0987654322', 'price_level' => '20000', 'channel' => 'gotit'],
        ])->assertOk()->assertJson(['imported_count' => 4, 'live_count' => 4, 'test_count' => 0, 'total_amount' => 370000]);

        $rows = DB::table('project_respondents')->orderBy('id')->get();
        $this->assertSame(['GIFT-0001', 'GIFT-0002', 'GIFT-0003', 'GIFT-0004'], $rows->pluck('respondent_id')->all());
        $this->assertSame(['0903412887', '0912556201', '0987654321', '0987654322'], $rows->pluck('phone_number')->all());
        $this->assertSame([100000, 50000, 200000, 20000], $rows->pluck('gift_amount')->map(fn ($amount) => (int) $amount)->all());
        $this->assertSame(['qr', 'sms', 'email', 'sms'], $rows->pluck('delivery_method')->all());
        $this->assertSame('0903412887', $rows[0]->respondent_phone_number);

        // The numbers go on in the next file, also after a row was removed.
        DB::table('project_respondents')->where('respondent_id', 'GIFT-0002')->delete();
        $this->import([
            ['phone_number' => '0911111111', 'price_level' => '10000', 'channel' => 'gotit'],
            ['phone_number' => '0911111112', 'price_level' => '10000', 'channel' => 'gotit', 'instance_id' => '0005'],
        ])->assertOk();
        $this->assertSame(['GIFT-0005', 'GIFT-0006'], DB::table('project_respondents')->where('phone_number', 'like', '091111111%')->orderBy('respondent_id')->pluck('respondent_id')->all());

        $list = $this->getJson('/api/project-management/projects/1/offline/respondents/show')->assertOk()->json('data');
        $this->assertSame([100000, 'qr', null, null, false], [$list[0]['price_level'], $list[0]['delivery_method'], $list[0]['employee_id'], $list[0]['province_name'], $list[0]['can_show_qr']]);
    }

    public function test_mistakes_are_reported_per_row_and_nothing_is_stored(): void
    {
        $rule = fn (array $row) => array_keys($this->import([$row + ['phone_number' => '0903412887', 'price_level' => '100000', 'channel' => 'gotit']])->assertUnprocessable()->json('errors'));

        $this->assertSame(['project_respondents.0.gift_amount'], $rule(['price_level' => '100']));
        $this->assertSame(['project_respondents.0.gift_amount'], $rule(['price_level' => '85000']));
        $this->assertSame(['project_respondents.0.gift_amount'], $rule(['price_level' => '50000000']));
        $this->assertSame(['project_respondents.0.gift_amount'], $rule(['price_level' => '']));
        $this->assertSame(['project_respondents.0.price_level'], $rule(['price_level' => '100k']));
        $this->assertSame(['project_respondents.0.phone_number'], $rule(['phone_number' => '12345']));
        $this->assertSame(['project_respondents.0.channel'], $rule(['channel' => 'momo']));
        $this->assertSame(['project_respondents.0.delivery_method'], $rule(['delivery_method' => 'zalo']));

        $this->assertSame(
            [[2, 'QR_NEEDS_GOTIT'], [3, 'EMAIL_REQUIRED'], [4, 'DUPLICATE_PHONE_NUMBER_IN_FILE'], [5, 'PRICE_LEVEL_NEEDS_FIELD_CODES'], [6, 'PROVINCE_NOT_FOUND'], [6, 'EMPLOYEE_NOT_FOUND']],
            array_map(fn ($error) => [$error['row'], $error['type']], $this->import([
                ['phone_number' => '0900000001', 'price_level' => '100000', 'channel' => 'vinnet', 'delivery_method' => 'qr'],
                ['phone_number' => '0900000002', 'price_level' => '100000', 'channel' => 'gotit', 'delivery_method' => 'email'],
                ['phone_number' => '0900000001', 'price_level' => '100000', 'channel' => 'gotit'],
                ['phone_number' => '0900000004', 'price_level' => 'main', 'channel' => 'gotit'],
                ['phone_number' => '0900000005', 'price_level' => '100000', 'channel' => 'gotit', 'province_name' => 'Atlantis', 'employee_id' => 'XX'],
            ])->assertUnprocessable()->json('errors'))
        );

        config(['mail.default' => 'log']);
        $this->assertSame('EMAIL_NOT_CONFIGURED', $this->import([
            ['phone_number' => '0900000002', 'price_level' => '100000', 'channel' => 'gotit', 'delivery_method' => 'email', 'email' => 'an@example.com'],
        ])->json('errors.0.type'));

        $this->assertSame(0, DB::table('project_respondents')->count());
    }

    public function test_a_file_with_price_levels_still_works_and_keeps_its_rules(): void
    {
        $row = ['instance_id' => '9001', 'shell_chainid' => 'SC1', 'province_name' => 'Hà Nội', 'employee_id' => 'HN001', 'respondent_phone_number' => '0901234567', 'phone_number' => '0901234567', 'email' => 'x@example.com', 'price_level' => 'main', 'channel' => 'vinnet'];

        $this->import([['location_id' => 'HN_A1'] + $row, ['instance_id' => '9002', 'location_id' => '_defaultsp', 'respondent_phone_number' => '0907654321', 'phone_number' => '0907654321'] + $row])
            ->assertOk()->assertJson(['live_count' => 1, 'test_count' => 1, 'total_amount' => 100000]);

        $this->assertSame('SC1-9001', DB::table('project_respondents')->value('respondent_id'));
        $this->assertNull(DB::table('project_respondents')->value('gift_amount'));
    }

    public function test_without_codes_the_project_status_decides_between_live_and_test(): void
    {
        foreach ([[Project::STATUS_ON_GOING, 'live'], [Project::STATUS_COMPLETED, 'live'], [Project::STATUS_IN_COMING, 'test'], [Project::STATUS_ON_HOLD, 'test']] as [$status, $expected]) {
            $this->assertSame($expected, ProjectRespondent::environmentFor($status, null, null, true), $status);
        }

        // A code that is given still counts, and surveys keep the strict rule.
        $this->assertSame('test', ProjectRespondent::environmentFor(Project::STATUS_ON_GOING, 'QC001', null, true));
        $this->assertSame('test', ProjectRespondent::environmentFor(Project::STATUS_ON_GOING, null, null));

        DB::table('project_details')->update(['status' => Project::STATUS_IN_COMING]);
        $this->import([['phone_number' => '0903412887', 'price_level' => '100000', 'channel' => 'gotit']])->assertJson(['test_count' => 1]);
        DB::table('project_details')->update(['status' => Project::STATUS_ON_GOING]);
        $this->assertSame('live', ProjectRespondent::first()->syncEnvironment());
    }

    public function test_a_gotit_voucher_for_the_imported_amount_is_shown_as_a_qr_code(): void
    {
        $this->import([['phone_number' => '0903412887', 'price_level' => '100000', 'channel' => 'gotit', 'delivery_method' => 'qr']])->assertOk();
        $id = DB::table('project_respondents')->value('id');
        $qr = "/api/project-management/projects/1/offline/respondents/{$id}/voucher-qr";
        $this->postJson($qr)->assertNotFound();

        $this->gotitSells(100000);
        $this->send('gotit', 'qr')->assertOk()->assertJson(['status_code' => 900]);
        Mail::assertNothingSent();

        Log::spy();
        $data = $this->postJson($qr)->assertOk()->json('data');
        $this->assertSame([self::LINK, 100000], [$data['voucher_link'], $data['amount']]);
        $this->assertStringStartsWith('data:image/png;base64,', $data['qr_code']);
        Log::shouldHaveReceived('info')->withArgs(fn ($message, $context = []) => !str_contains($message . json_encode($context), 'AbCd1234'));
        $this->assertTrue($this->getJson('/api/project-management/projects/1/offline/respondents/show')->json('data.0.can_show_qr'));

        $this->postJson("/api/project-management/projects/2/offline/respondents/{$id}/voucher-qr")->assertNotFound();
        Sanctum::actingAs(User::findOrFail(2));
        $this->postJson($qr)->assertForbidden();
    }

    public function test_switched_off_no_qr_code_is_shown_and_no_gift_is_bought_for_one(): void
    {
        $this->gotitSells(100000);
        $row = ['phone_number' => '0903412887', 'price_level' => '100000', 'channel' => 'gotit', 'delivery_method' => 'qr'];
        $this->import([$row, ['phone_number' => '0912556201'] + $row])->assertOk();
        $this->send('gotit', 'qr')->assertOk();
        $list = fn () => $this->getJson('/api/project-management/projects/1/offline/respondents/show')->assertOk()->json();
        [$waiting, $sent] = [collect($list()['data'])->firstWhere('status', 'pending'), collect($list()['data'])->firstWhere('status', 'success')];
        $this->assertTrue($sent['can_show_qr']);

        config(['voucher_qr.enabled' => false]);

        $this->assertFalse($list()['meta']['qr_enabled']);
        $this->assertSame([false, false], array_column($list()['data'], 'can_show_qr'));
        $this->postJson("/api/project-management/projects/1/offline/respondents/{$sent['id']}/voucher-qr")->assertNotFound();
        $errors = $this->import([['phone_number' => '0911111111'] + $row])->assertUnprocessable()->json('errors');
        $this->assertSame(['QR_DISABLED'], array_column($errors, 'type'));

        $bought = DB::table('project_gotit_voucher_transactions')->count();
        $send = fn () => $this->postJson('/api/project-management/gotit/transaction', [
            'token' => $waiting['token'], 'service_type' => 'voucher', 'service_code' => 'x', 'phone_number' => $waiting['phone_number'],
            'provider' => 'gotit', 'delivery_method' => 'qr', 'mode' => 'offline',
        ]);
        $send()->assertConflict()->assertJson(['status_code' => 910]);
        $this->assertSame($bought, DB::table('project_gotit_voucher_transactions')->count());
        $this->assertSame('pending', collect($list()['data'])->firstWhere('id', $waiting['id'])['status']);
    }

    public function test_a_gotit_voucher_is_sent_by_email_and_a_failed_email_can_be_recovered(): void
    {
        $this->import([['phone_number' => '0903412887', 'price_level' => '100000', 'channel' => 'gotit', 'delivery_method' => 'email', 'email' => 'an@example.com']])->assertOk();
        $id = DB::table('project_respondents')->value('id');

        $this->gotitSells(100000);
        $this->send('gotit', 'email')->assertOk()->assertJson(['status_code' => 900]);
        Mail::assertSent(RespondentGiftMail::class, fn ($mail) => $mail->hasTo('an@example.com') && $mail->voucherLink === self::LINK && $mail->amount === 100000);
        $this->assertSame(ProjectRespondent::STATUS_RESPONDENT_GIFT_RECEIVED, DB::table('project_respondents')->value('status'));
        $this->postJson("/api/project-management/projects/1/offline/respondents/{$id}/voucher-qr")->assertNotFound();

        // Bought but not delivered: staff can hand the voucher over themselves.
        DB::table('project_respondents')->update(['status' => ProjectRespondent::STATUS_RESPONDENT_GIFT_NOT_RECEIVED]);
        $this->postJson("/api/project-management/projects/1/offline/respondents/{$id}/voucher-qr")->assertOk();
    }

    public function test_an_email_that_cannot_be_sent_is_reported(): void
    {
        $this->import([['phone_number' => '0903412887', 'price_level' => '100000', 'channel' => 'gotit', 'delivery_method' => 'email', 'email' => 'an@example.com']])->assertOk();
        $this->gotitSells(100000);
        Mail::shouldReceive('to->send')->andThrow(new \RuntimeException('Connection refused'));

        $this->send('gotit', 'email')->assertStatus(400)->assertJson(['status_code' => 997, 'message' => ProjectRespondent::ERROR_EMAIL_SEND_FAILED]);
        $this->assertSame(ProjectRespondent::STATUS_RESPONDENT_GIFT_NOT_RECEIVED, DB::table('project_respondents')->value('status'));
    }

    public function test_a_refused_sms_keeps_the_reason_and_the_voucher_can_be_handed_over(): void
    {
        $this->import([['phone_number' => '0903412887', 'price_level' => '100000', 'channel' => 'gotit']])->assertOk();
        $this->gotitSells(100000);
        $this->mock(APICMCObject::class)->shouldReceive('send_sms')->once()->with('0903412887', Mockery::pattern('/' . preg_quote(self::LINK, '/') . '/'), 'IPSOS_ref-1')
            ->andReturn(['status' => '-12', 'statusDescription' => 'Địa chỉ IP không được đăng ký gửi tin [CMC -12]', 'countSms' => 0]);

        $this->assertStringContainsString('CMC -12', $this->send('gotit', 'sms')->assertStatus(400)->assertJson(['status_code' => 997])->json('message'));
        $this->assertStringContainsString('CMC -12', DB::table('project_gotit_sms_transactions')->value('sms_status'));
        $this->assertTrue($this->getJson('/api/project-management/projects/1/offline/respondents/show')->json('data.0.can_show_qr'));
    }

    public function test_nothing_is_bought_when_the_email_could_not_be_sent(): void
    {
        $this->import([['phone_number' => '0903412887', 'price_level' => '100000', 'channel' => 'gotit']])->assertOk();
        $this->mock(APIObject::class)->shouldNotReceive('get_vouchers');

        DB::table('project_respondents')->update(['delivery_method' => 'email']);
        $this->send('gotit', 'email')->assertUnprocessable()->assertJson(['status_code' => 906, 'message' => ProjectRespondent::ERROR_EMAIL_REQUIRED]);

        config(['mail.default' => 'log']);
        $this->send('gotit', 'email', ['email' => 'an@example.com'])->assertUnprocessable()->assertJson(['message' => ProjectRespondent::ERROR_EMAIL_NOT_CONFIGURED]);

        $this->assertSame(0, DB::table('project_gotit_voucher_transactions')->count());
        $this->assertSame(ProjectRespondent::STATUS_RESPONDENT_PENDING, DB::table('project_respondents')->value('status'));
        $this->assertSame('active', DB::table('project_respondent_tokens')->value('status'));
    }

    public function test_vinnet_cards_are_sent_by_email(): void
    {
        $this->import([['phone_number' => '0903412887', 'price_level' => '70000', 'channel' => 'vinnet', 'delivery_method' => 'email', 'email' => 'an@example.com']])->assertOk();

        $this->mock(VinnetService::class, function ($mock) {
            $mock->shouldReceive('get_service_code')->andReturn('S0012');
            $mock->shouldReceive('authenticate_token')->andReturn(['code' => 0, 'token' => 't', 'reqUuid' => 'r']);
            $mock->shouldReceive('query_service')->andReturn(['code' => 0, 'reqUuid' => 'q', 'service_items' => [['itemValue' => 20000], ['itemValue' => 50000]]]);
            $mock->shouldReceive('split_amount')->with(70000, Mockery::any())->andReturn([50000, 20000]);
            $mock->shouldReceive('generate_formated_uuid')->andReturn('uuid-1', 'uuid-2');
            $mock->shouldReceive('pay_service')->andReturnUsing(fn ($uuid, $_, $code, $token, $item) => ['code' => 0, 'reqUuid' => $uuid, 'pay_item' => [
                'totalAmt' => $item['itemValue'], 'commission' => 0, 'discount' => 0, 'paymentAmt' => $item['itemValue'], 'recipientType' => 'NT',
                'cardItems' => [['serialNo' => 'S' . $item['itemValue'], 'pinCode' => 'P' . $item['itemValue'], 'expiryDate' => '31/12/2027']],
            ]]);
        });

        $this->send('vinnet', 'email')->assertOk()->assertJson(['status_code' => 900]);
        Mail::assertSent(RespondentGiftMail::class, function ($mail) {
            $html = $mail->render();

            return $mail->amount === 70000 && count($mail->cards) === 2 && str_contains($html, 'P50000') && str_contains($html, 'P20000') && str_contains($html, '70.000');
        });
        $this->assertSame(2, DB::table('project_vinnet_transactions')->where('vinnet_token_status', TransactionStatus::STATUS_VERIFIED)->count());
    }

    public function test_who_added_a_gift_and_why_is_kept(): void
    {
        $this->import([['phone_number' => '0903412887', 'price_level' => '100000', 'channel' => 'gotit', 'note' => 'Bổ sung mẫu']])->assertOk();

        $row = $this->getJson('/api/project-management/projects/1/offline/respondents/show')->assertOk()->json('data.0');
        $this->assertSame(['Nhan Ho', 'Bổ sung mẫu', null, true], [$row['created_by'], $row['note'], $row['edited_by'], $row['can_edit']]);
        $this->assertNotNull($row['created_at']);
        $token = DB::table('project_respondent_tokens')->first();
        $this->assertSame("{$token->token_public}.{$token->batch_id}", $row['token']);
    }

    public function test_a_waiting_gift_is_edited_with_the_rules_of_the_import(): void
    {
        $this->import([
            ['phone_number' => '0903412887', 'price_level' => '100000', 'channel' => 'gotit', 'delivery_method' => 'qr'],
            ['phone_number' => '0912556201', 'price_level' => '100000', 'channel' => 'gotit'],
        ])->assertOk();
        $id = DB::table('project_respondents')->value('id');
        $row = ['phone_number' => '903 412 888', 'gift_amount' => '50000', 'channel' => 'vinnet', 'delivery_method' => 'sms', 'note' => 'Sai số'];

        $this->assertSame(['QR_NEEDS_GOTIT'], array_column($this->edit($id, ['delivery_method' => 'qr'] + $row)->assertUnprocessable()->json('errors'), 'type'));
        $this->assertSame(['DUPLICATE_PHONE_NUMBER'], array_column($this->edit($id, ['phone_number' => '0912556201'] + $row)->assertUnprocessable()->json('errors'), 'type'));
        $this->assertSame(['gift_amount'], array_keys($this->edit($id, ['gift_amount' => '85000'] + $row)->assertUnprocessable()->json('errors')));
        $this->assertSame('0903412887', DB::table('project_respondents')->value('phone_number'));

        $this->edit($id, $row)->assertOk()->assertJson(['data' => [
            'phone_number' => '0903412888', 'respondent_phone_number' => '0903412888', 'price_level' => 50000, 'channel' => 'vinnet', 'delivery_method' => 'sms', 'note' => 'Sai số', 'edited_by' => 'Nhan Ho',
        ]]);

        $this->putJson("/api/project-management/projects/2/offline/respondents/{$id}", $row)->assertNotFound();
        Sanctum::actingAs(User::findOrFail(2));
        $this->edit($id, $row)->assertForbidden();
    }

    public function test_only_gifts_that_are_waiting_and_were_added_here_can_be_edited(): void
    {
        $this->import([['phone_number' => '0903412887', 'price_level' => '100000', 'channel' => 'gotit']])->assertOk();
        $id = DB::table('project_respondents')->value('id');
        $row = ['phone_number' => '0903412888', 'gift_amount' => 50000, 'channel' => 'gotit', 'delivery_method' => 'sms'];

        // Being sent right now.
        $lock = ProjectRespondent::find($id)->giftLock();
        $lock->get();
        $this->edit($id, $row)->assertStatus(409);
        $lock->release();

        DB::table('project_respondents')->update(['status' => ProjectRespondent::STATUS_RESPONDENT_GIFT_RECEIVED]);
        $this->edit($id, $row)->assertStatus(409);

        // A survey respondent, whose gift follows from the interview.
        DB::table('project_respondents')->update(['status' => ProjectRespondent::STATUS_RESPONDENT_PENDING]);
        DB::table('project_respondent_tokens')->update(['batch_id' => null]);
        $this->edit($id, $row)->assertStatus(409);
    }

    public function test_a_row_with_a_price_level_keeps_it_unless_the_amount_is_changed(): void
    {
        $this->import([['instance_id' => '1', 'shell_chainid' => 'SC1', 'province_name' => 'Hà Nội', 'employee_id' => 'HN001', 'location_id' => 'HN_A1', 'phone_number' => '0901234567', 'price_level' => 'main', 'channel' => 'gotit']])->assertOk();
        $id = DB::table('project_respondents')->value('id');
        $row = ['phone_number' => '0901234568', 'gift_amount' => 50000, 'channel' => 'gotit', 'delivery_method' => 'sms'];

        $this->edit($id, $row)->assertOk();
        $this->assertSame(['main', null], [DB::table('project_respondents')->value('price_level'), DB::table('project_respondents')->value('gift_amount')]);
        $this->edit($id, ['gift_amount' => 60000] + $row)->assertOk()->assertJsonPath('data.price_level', 60000);
    }

    public function test_a_page_opened_before_the_edit_sends_to_the_new_number_or_not_at_all(): void
    {
        $this->import([['phone_number' => '0912556201', 'price_level' => '100000', 'channel' => 'gotit', 'delivery_method' => 'qr']])->assertOk();
        $this->mock(VinnetService::class)->shouldNotReceive('authenticate_token');
        // The page still thinks this one goes through Vinnet.
        $this->send('vinnet', 'sms')->assertStatus(409)->assertJson(['status_code' => 909]);

        $this->gotitSells(100000);
        $this->mock(APICMCObject::class)->shouldNotReceive('send_sms');
        // It sends an old phone number and method; the stored ones are used.
        $this->send('gotit', 'sms')->assertOk();
        $this->assertSame(['0912556201', 'qr'], [DB::table('project_respondents')->value('phone_number'), DB::table('project_respondents')->value('delivery_method')]);
    }

    public function test_an_edit_between_reading_and_locking_stops_the_gift(): void
    {
        $this->import([['phone_number' => '0903412887', 'price_level' => '100000', 'channel' => 'gotit']])->assertOk();
        $respondent = ProjectRespondent::first();
        $this->assertFalse($respondent->giftChangedSinceLoaded());

        DB::table('project_respondents')->update(['gift_amount' => 50000]);
        $this->assertTrue($respondent->giftChangedSinceLoaded());
        DB::table('project_respondents')->delete();
        $this->assertTrue($respondent->giftChangedSinceLoaded());
    }

    public function test_the_list_is_exported_as_it_is_filtered_and_without_the_voucher(): void
    {
        $this->gotitSells(100000);
        $this->import([
            ['phone_number' => '0903412887', 'price_level' => '100000', 'channel' => 'gotit', 'delivery_method' => 'sms'],
            ['phone_number' => '0912556201', 'price_level' => '70000', 'channel' => 'vinnet', 'delivery_method' => 'sms'],
            ['phone_number' => '0912556202', 'price_level' => 'main', 'channel' => 'gotit', 'province_name' => 'Hà Nội', 'employee_id' => 'HN001', 'location_id' => 'HN1'],
        ])->assertOk();
        DB::table('project_respondents')->insert(array_merge((array) DB::table('project_respondents')->first(), ['id' => 99, 'project_id' => 2]));
        $this->mock(APICMCObject::class, fn ($mock) => $mock->shouldReceive('send_sms')->andReturn(['status' => 1, 'statusDescription' => 'OK', 'countSms' => 1]));
        $this->send('gotit', 'sms')->assertOk()->assertJson(['status_code' => 900]);
        Schema::table('project_details', fn (Blueprint $t) => $t->string('symphony')->nullable());
        DB::connection()->getPdo()->sqliteCreateFunction('CONCAT_WS', fn ($separator, ...$values) => implode($separator, array_filter($values, fn ($value) => $value !== null)));

        $export = fn (?string $search = null, ?string $status = null) => new class(Project::find(1), $search, $status, 'admin', new \App\Services\VinnetService()) extends GiftRecipientsExport {
            // SQLite has no GROUP_CONCAT(... SEPARATOR ...).
            protected function gotitTransactions(): Builder
            {
                return DB::table('project_gotit_voucher_transactions')->groupBy('project_respondent_id')
                    ->selectRaw('project_respondent_id, SUM(voucher_value) as total_amount, MAX(voucher_status) as statuses, NULL as invoice_comments');
            }

            protected function vinnetTransactions(): Builder
            {
                return DB::table('project_vinnet_transactions')->groupBy('project_respondent_id')
                    ->selectRaw('project_respondent_id, SUM(total_amt) as total_amount, MAX(vinnet_token_message) as statuses, NULL as invoice_comments');
            }
        };
        $rows = fn (...$filter) => $export(...$filter)->query()->get()->map(fn ($row) => array_combine($export()->headings(), $export()->map($row)));

        $all = $rows();
        $this->assertSame(['090****887', '091****201', '091****202'], $all->pluck('Phone Number')->all());
        $this->assertEquals([100000, 70000, 50000], $all->pluck('Amount')->all());
        $this->assertStringNotContainsString(self::LINK, json_encode($all, JSON_UNESCAPED_SLASHES));
        $this->assertStringNotContainsString('SN1', json_encode($all));
        $this->assertSame(['090****887'], $rows(null, 'success')->pluck('Phone Number')->all());
        $this->assertSame(['091****202'], $rows('0912 556 202', 'pending')->pluck('Phone Number')->all());

        $this->getJson('/api/project-management/projects/9/offline/respondents/export')->assertNotFound();
        $this->getJson('/api/project-management/projects/1/offline/respondents/export?status=unknown')->assertUnprocessable();
        Sanctum::actingAs(User::findOrFail(2));
        $this->getJson('/api/project-management/projects/1/offline/respondents/export')->assertForbidden();
    }

    public function test_only_a_waiting_respondent_can_be_deleted(): void
    {
        $this->import([['phone_number' => '0903412887', 'price_level' => '100000', 'channel' => 'gotit']])->assertOk();
        $row = DB::table('project_respondents')->first();
        $delete = fn () => $this->deleteJson("/api/project-management/projects/1/offline/respondents/{$row->id}/destroy", ['shell_chainid' => $row->shell_chainid, 'respondent_id' => $row->respondent_id]);

        // Their voucher, which was paid for, would go with them.
        DB::table('project_respondents')->update(['status' => ProjectRespondent::STATUS_RESPONDENT_GIFT_RECEIVED]);
        $delete()->assertStatus(409);
        $this->assertSame(1, DB::table('project_respondents')->count());

        DB::table('project_respondents')->update(['status' => ProjectRespondent::STATUS_RESPONDENT_PENDING]);
        $delete()->assertOk()->assertJson(['success' => true]);
        $this->assertSame(0, DB::table('project_respondents')->count());
    }

    private function edit(int $id, array $row): TestResponse
    {
        return $this->putJson("/api/project-management/projects/1/offline/respondents/{$id}", $row);
    }

    private function import(array $rows): TestResponse
    {
        return $this->postJson('/api/project-management/projects/1/offline/respondents/store', ['project_respondents' => $rows]);
    }

    private function send(string $provider, string $method, array $more = []): TestResponse
    {
        $token = DB::table('project_respondent_tokens')->first();

        return $this->postJson("/api/project-management/{$provider}/transaction", $more + [
            'token' => "{$token->token_public}.{$token->batch_id}", 'mode' => 'offline', 'phone_number' => '0903412887',
            'service_type' => 'voucher', 'service_code' => 'S0003', 'provider' => $provider, 'delivery_method' => $method,
        ]);
    }

    private function gotitSells(int $amount): void
    {
        $this->mock(APIObject::class, function ($mock) use ($amount) {
            $mock->shouldReceive('setTransactionRefId', 'setSignatureData')->andReturnNull();
            $mock->shouldReceive('generate_signature')->andReturn('signature');
            $mock->shouldReceive('getTransactionRefId')->andReturn('IPSOS_ref-1');
            $mock->shouldReceive('get_vouchers')->once()->with('v', Mockery::on(fn ($request) => $request['productPriceId'] === 2992))->andReturn(['vouchers' => [[
                'voucherCode' => 'secret', 'voucherLink' => self::LINK, 'voucherSerial' => 'SN1', 'expiryDate' => '2027-06-01',
                'product' => ['productId' => 1541, 'price' => ['priceValue' => $amount, 'priceId' => 2992]],
            ]]]);
        });
    }
}
