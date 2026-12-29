<?php

namespace Tests\Feature;

use App\Models\ProjectGotItVoucherTransaction;
use App\Models\ProjectRespondent;
use App\Models\User;
use Illuminate\Database\QueryException;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Schema;
use Illuminate\Testing\TestResponse;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class VoucherQrAccessTest extends TestCase
{
    private const LINK = 'https://v.gotit.vn/SECRET';

    protected function setUp(): void
    {
        parent::setUp();

        config(['database.default' => 'sqlite', 'database.connections.sqlite.database' => ':memory:', 'voucher_qr.per_10_minutes' => 3, 'voucher_qr.per_day' => 5]);
        DB::purge('sqlite');

        $tables = [
            'roles' => fn (Blueprint $t) => [$t->string('name')],
            'users' => fn (Blueprint $t) => [$t->string('name'), $t->string('email'), $t->string('password'), $t->boolean('is_active')->default(true)],
            'user_details' => fn (Blueprint $t) => [$t->foreignId('user_id'), $t->foreignId('role_id')],
            'projects' => fn (Blueprint $t) => [$t->string('internal_code'), $t->string('project_name')],
            'project_respondents' => fn (Blueprint $t) => [$t->foreignId('project_id'), $t->string('respondent_id'), $t->string('delivery_method')->nullable(), $t->string('status')],
            'project_gotit_voucher_transactions' => fn (Blueprint $t) => [
                $t->foreignId('project_respondent_id'), $t->string('transaction_ref_id'), $t->double('voucher_value'), $t->string('voucher_link')->nullable(),
                $t->string('voucher_link_group')->nullable(), $t->string('voucher_status'), $t->string('voucher_expired_date')->nullable(),
            ],
        ];

        foreach ($tables as $name => $columns) {
            Schema::create($name, function (Blueprint $table) use ($columns) {
                $table->id();
                $columns($table);
                $table->timestamps();
            });
        }

        foreach (['2026_05_12_032736_create_notifications_table_1', '2026_12_22_000004_add_data_to_notifications_table', '2026_12_29_000001_create_voucher_qr_views_table'] as $migration) {
            (require database_path("migrations/{$migration}.php"))->up();
        }

        DB::table('roles')->insert([['id' => 1, 'name' => 'Admin'], ['id' => 2, 'name' => 'Finance']]);
        foreach ([[1, 'Nhan Ho', 1, true], [2, 'Lan Tran', 1, true], [3, 'Thu Vo', 2, true], [4, 'Old Admin', 1, false]] as [$id, $name, $role, $active]) {
            DB::table('users')->insert(['id' => $id, 'name' => $name, 'email' => "{$id}@example.com", 'password' => 'x', 'is_active' => $active]);
            DB::table('user_details')->insert(['user_id' => $id, 'role_id' => $role]);
        }
        DB::table('projects')->insert([['id' => 1, 'internal_code' => 'VN2604', 'project_name' => 'BHT'], ['id' => 2, 'internal_code' => 'VN2605', 'project_name' => 'OTHER']]);

        // Respondents 1 to 9, each with a voucher of the same id; 8 and 9 belong to the other project.
        foreach (range(1, 9) as $id) {
            DB::table('project_respondents')->insert(['id' => $id, 'project_id' => $id < 8 ? 1 : 2, 'respondent_id' => "R{$id}", 'delivery_method' => 'qr', 'status' => ProjectRespondent::STATUS_RESPONDENT_GIFT_RECEIVED]);
            DB::table('project_gotit_voucher_transactions')->insert($this->voucher($id));
        }

        $this->travelTo('2026-12-29 09:00:00');
        $this->as(1);
    }

    public function test_an_opening_is_written_down_before_the_code_is_given(): void
    {
        Log::spy();

        $data = $this->open(1)->assertOk()->json('data');
        $this->assertSame([self::LINK . '1', 100000, ['count' => 0, 'latest' => []]], [$data['voucher_link'], $data['amount'], $data['earlier']]);
        $this->assertStringStartsWith('data:image/png;base64,', $data['qr_code']);

        $row = DB::table('voucher_qr_views')->sole();
        $this->assertSame([1, 1, 'shown', null, '127.0.0.1', '2026-12-29 09:00:00'], [$row->voucher_transaction_id, $row->user_id, $row->result, $row->reason, $row->ip_address, $row->created_at]);
        $this->assertStringNotContainsString('SECRET', json_encode($row));
        Log::shouldHaveReceived('info')->once()->withArgs(fn ($message, $context) => $context['ip'] === '127.0.0.1' && !str_contains($message . json_encode($context), 'SECRET'));

        // The voucher cannot be deleted from under its history.
        try {
            DB::table('project_gotit_voucher_transactions')->where('id', 1)->delete();
            $this->fail('The voucher was deleted.');
        } catch (QueryException) {
            $this->assertSame(9, DB::table('project_gotit_voucher_transactions')->count());
        }

        // No history, no code.
        Schema::drop('voucher_qr_views');
        $this->assertStringNotContainsString('SECRET', $this->open(2)->assertStatus(500)->content());
    }

    public function test_opening_a_voucher_again_needs_a_reason(): void
    {
        $this->open(1)->assertOk();

        // Closed by mistake: the same person gets it back for a while.
        $this->travel(14)->minutes();
        $this->open(1)->assertOk()->assertJsonPath('data.earlier.count', 1);

        $this->travel(15)->minutes();
        foreach ([null, '   '] as $reason) {
            $refused = $this->open(1, $reason)->assertUnprocessable()->assertJsonPath('data.earlier.count', 2)->assertJsonPath('data.earlier.latest.0.opened_by', 'Nhan Ho');
            $this->assertStringNotContainsString('SECRET', $refused->content());
        }
        $this->open(1, str_repeat('x', 256))->assertUnprocessable()->assertJsonStructure(['errors' => ['reason']]);
        $this->assertSame(2, DB::table('voucher_qr_views')->count());
        $this->open(1, 'Khách làm mất mã')->assertOk();

        // Somebody else always says why, and sees who had it before.
        $this->as(2);
        $this->open(1)->assertUnprocessable()->assertJsonPath('data.earlier.latest.0.reason', 'Khách làm mất mã');
        $earlier = $this->open(1, 'Máy của Nhân hết pin')->assertOk()->json('data.earlier');
        $this->assertSame([3, ['Khách làm mất mã', null, null]], [$earlier['count'], array_column($earlier['latest'], 'reason')]);
        $this->assertSame('2026-12-29T09:29:00+00:00', $earlier['latest'][0]['opened_at']);
        $this->open(1)->assertOk();
    }

    public function test_a_new_voucher_of_the_same_respondent_is_a_first_opening(): void
    {
        $this->open(1)->assertOk();
        $this->travel(1)->hours();

        DB::table('project_gotit_voucher_transactions')->where('id', 1)->update(['voucher_status' => ProjectGotItVoucherTransaction::STATUS_CANCELLED_PREFIX . '29/12/2026']);
        $this->open(1)->assertNotFound();
        DB::table('project_gotit_voucher_transactions')->insert(['id' => 11, 'project_respondent_id' => 1] + $this->voucher(11));
        $this->open(1)->assertOk()->assertJsonPath('data.voucher_link', self::LINK . '11')->assertJsonPath('data.earlier.count', 0);
    }

    public function test_an_account_opens_a_limited_number_of_vouchers_in_ten_minutes(): void
    {
        foreach ([1, 2, 3] as $id) {
            $this->open($id)->assertOk();
            $this->travel(1)->minutes();
        }

        // 09:03. The first of the three was at 09:00.
        $refused = $this->open(4)->assertStatus(429)->assertJsonPath('data', ['count' => 3, 'minutes' => 10, 'retry_at' => '2026-12-29T09:10:00+00:00']);
        $this->assertStringNotContainsString('SECRET', $refused->content());
        $this->assertSame(['shown', 'shown', 'shown', 'blocked'], DB::table('voucher_qr_views')->orderBy('id')->pluck('result')->all());

        // One they had already is still theirs, and another account is not held up.
        $this->open(1)->assertOk();
        $this->as(2);
        $this->open(4)->assertOk()->assertJsonPath('data.earlier.count', 0);

        $this->as(1);
        $this->travelTo('2026-12-29 09:09:59');
        $this->open(5)->assertStatus(429);
        $this->travelTo('2026-12-29 09:10:00');
        $this->open(5)->assertOk();
        $this->open(6)->assertStatus(429)->assertJsonPath('data.retry_at', '2026-12-29T09:11:00+00:00');
    }

    public function test_an_account_opens_a_limited_number_of_vouchers_in_a_day(): void
    {
        foreach ([1, 2, 3, 4, 5] as $id) {
            $this->open($id)->assertOk();
            $this->travel(1)->hours();
        }

        $this->open(6)->assertStatus(429)->assertJsonPath('data', ['count' => 5, 'minutes' => null, 'retry_at' => '2026-12-30T00:00:00+00:00']);
        $this->open(1, 'Gửi lại')->assertOk();

        // Opening an old one again does not use up the next day.
        $this->travelTo('2026-12-30 00:00:00');
        $this->open(1, 'Gửi lại')->assertOk();
        foreach ([6, 7, 8, 9] as $id) {
            $this->open($id, project: $id < 8 ? 1 : 2)->assertOk();
            $this->travel(1)->hours();
        }
    }

    public function test_a_missing_or_empty_setting_means_the_default_limit(): void
    {
        // Null is also what an old config cache gives after an update.
        config(['voucher_qr.per_10_minutes' => null, 'voucher_qr.per_day' => '0']);

        foreach (range(11, 30) as $id) {
            $this->open(1)->assertOk();
            DB::table('project_gotit_voucher_transactions')->insert(['project_respondent_id' => 2] + $this->voucher($id));
            DB::table('voucher_qr_views')->insert(['voucher_transaction_id' => $id, 'user_id' => 1, 'result' => 'shown', 'created_at' => now()]);
        }

        // 20 of these and the first one.
        $this->open(3)->assertStatus(429)->assertJsonPath('data.count', 21);
    }

    public function test_the_other_admins_are_told_when_a_limit_is_reached(): void
    {
        config(['voucher_qr.per_10_minutes' => 1]);
        $this->open(1)->assertOk();
        $this->assertSame(0, DB::table('notifications')->count());

        $this->open(2)->assertStatus(429);
        $this->open(3)->assertStatus(429);
        // Not the account itself, not Finance, nobody who left; and once, however often it is tried.
        $alert = DB::table('notifications')->sole();
        $this->assertSame([2, 1, 1, 'voucher_qr_limit', '/project-management/projects/1/gifts?qr_by=1'], [$alert->user_id, $alert->created_by, $alert->project_id, $alert->type, $alert->url]);
        $this->assertSame(['actor' => 'Nhan Ho', 'count' => 1, 'minutes' => 10, 'internal_code' => 'VN2604', 'project_name' => 'BHT'], json_decode($alert->data, true));
        $this->assertSame('Nhan Ho opened the voucher QR codes of 1 respondents within 10 minutes and was stopped · VN2604 BHT', $alert->message);

        // Still going on later: the same line moves up while it is unread, and there is a new one after it was read.
        $this->travel(11)->minutes();
        $this->open(2)->assertOk();
        $this->open(3)->assertStatus(429);
        $this->assertSame([$alert->id, '2026-12-29 09:11:00'], [DB::table('notifications')->sole()->id, DB::table('notifications')->sole()->created_at]);

        DB::table('notifications')->update(['read_at' => now()]);
        $this->travel(11)->minutes();
        $this->open(3)->assertOk();
        $this->open(4)->assertStatus(429);
        $this->assertSame(2, DB::table('notifications')->count());

        $this->as(2);
        $this->getJson('/api/notifications')->assertOk()->assertJsonPath('data.0.data.actor', 'Nhan Ho')->assertJsonPath('meta.unread', 1);
    }

    public function test_the_openings_are_listed_by_project_and_by_person(): void
    {
        config(['voucher_qr.per_10_minutes' => 2]);
        $this->open(1)->assertOk();
        $this->open(8, project: 2)->assertOk();
        $this->open(9, project: 2)->assertStatus(429);
        $this->as(2);
        $this->open(1, 'Gửi lại')->assertOk();

        $list = fn (string $query) => $this->getJson("/api/project-management/voucher-qr-views?{$query}")->assertOk();
        $short = fn (TestResponse $response) => array_map(fn ($row) => "{$row['opened_by']} {$row['project_code']} {$row['respondent_id']} {$row['order_code']} {$row['result']}", $response->json('data'));

        $this->assertSame(['Lan Tran VN2604 R1 G1 shown', 'Nhan Ho VN2604 R1 G1 shown'], $short($list('project_id=1')));
        $this->assertSame(['Nhan Ho VN2605 R9 G9 blocked', 'Nhan Ho VN2605 R8 G8 shown', 'Nhan Ho VN2604 R1 G1 shown'], $short($list('user_id=1')));
        $this->assertSame([4, 2], [$list('per_page=2')->json('meta.total'), count($list('per_page=2')->json('data'))]);
        $row = $list('user_id=2')->json('data.0');
        $this->assertSame(['Gửi lại', 100000, '127.0.0.1'], [$row['reason'], $row['amount'], $row['ip_address']]);
        $this->assertStringNotContainsString('SECRET', $list('')->content());

        $this->as(3);
        $this->getJson('/api/project-management/voucher-qr-views')->assertForbidden();
        $this->open(2)->assertForbidden();
    }

    private function voucher(int $id): array
    {
        return ['id' => $id, 'project_respondent_id' => $id, 'transaction_ref_id' => "G{$id}", 'voucher_value' => 100000, 'voucher_link' => self::LINK . $id, 'voucher_status' => ProjectGotItVoucherTransaction::STATUS_VOUCHER_SUCCESS];
    }

    private function as(int $userId): void
    {
        Sanctum::actingAs(User::findOrFail($userId));
    }

    private function open(int $respondentId, ?string $reason = null, int $project = 1): TestResponse
    {
        return $this->postJson("/api/project-management/projects/{$project}/offline/respondents/{$respondentId}/voucher-qr", ['reason' => $reason]);
    }
}
