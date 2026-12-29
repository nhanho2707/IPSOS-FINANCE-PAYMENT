<?php

namespace Tests\Feature;

use App\Models\ProjectGotItVoucherTransaction as Voucher;
use App\Models\User;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class GotItVoucherCancellationTest extends TestCase
{
    private const URL = '/api/transaction-management/gotit/vouchers';

    protected function setUp(): void
    {
        parent::setUp();

        config(['database.default' => 'sqlite', 'database.connections.sqlite.database' => ':memory:']);
        DB::purge('sqlite');
        // 23:30 on the 23rd on a UTC server is already the 24th in Vietnam.
        $this->travelTo('2026-12-23 23:30:00');

        $tables = [
            'roles' => fn (Blueprint $t) => [$t->string('name')],
            'users' => fn (Blueprint $t) => [$t->string('name'), $t->string('email'), $t->string('password'), $t->boolean('is_active')->default(true)],
            'user_details' => fn (Blueprint $t) => [$t->foreignId('user_id'), $t->foreignId('role_id')],
            'projects' => fn (Blueprint $t) => [$t->string('internal_code'), $t->string('project_name')],
            'project_respondents' => fn (Blueprint $t) => [$t->foreignId('project_id'), $t->string('respondent_id'), $t->string('phone_number')],
            'account_deposits' => fn (Blueprint $t) => [$t->string('account_type'), $t->double('amount'), $t->timestamp('voided_at')->nullable()],
            'project_gotit_voucher_transactions' => fn (Blueprint $t) => [
                $t->foreignId('project_respondent_id'), $t->string('transaction_ref_id'), $t->string('voucher_serial')->nullable(), $t->string('voucher_serial_group')->nullable(),
                $t->double('amount'), $t->string('voucher_link')->nullable(), $t->string('voucher_status'),
            ],
        ];

        foreach ($tables as $name => $columns) {
            Schema::create($name, function (Blueprint $table) use ($columns) {
                $table->id();
                $columns($table);
                $table->timestamps();
            });
        }

        (require database_path('migrations/2026_12_24_000001_add_cancellation_to_project_gotit_voucher_transactions_table.php'))->up();

        DB::table('roles')->insert([['id' => 1, 'name' => 'Finance'], ['id' => 2, 'name' => 'Researcher']]);
        foreach ([1 => 'Lan Tran', 2 => 'Quang Le'] as $id => $name) {
            DB::table('users')->insert(['id' => $id, 'name' => $name, 'email' => "u{$id}@example.com", 'password' => 'x']);
            DB::table('user_details')->insert(['user_id' => $id, 'role_id' => $id]);
        }
        DB::table('projects')->insert(['id' => 1, 'internal_code' => 'VN2604', 'project_name' => 'BHT']);
        DB::table('account_deposits')->insert(['account_type' => 'gotit', 'amount' => 1000000]);

        foreach ([1 => Voucher::STATUS_VOUCHER_SUCCESS, 2 => Voucher::STATUS_VOUCHER_SUCCESS, 3 => 'Voucher được cancelled by GotIt ngày 01/03/2026', 4 => Voucher::STATUS_VOUCHER_PENDING] as $id => $status) {
            DB::table('project_respondents')->insert(['id' => $id, 'project_id' => 1, 'respondent_id' => "R{$id}", 'phone_number' => "090341288{$id}"]);
            DB::table('project_gotit_voucher_transactions')->insert([
                'id' => $id, 'project_respondent_id' => $id, 'transaction_ref_id' => "IPSOS-{$id}", 'voucher_serial' => "SN{$id}", 'amount' => 100000,
                'voucher_link' => 'https://v.gotit.vn/secret', 'voucher_status' => $status, 'created_at' => now(),
            ]);
        }

        Sanctum::actingAs(User::findOrFail(1));
    }

    public function test_cancelling_records_who_when_and_why_and_returns_the_amount_to_the_balance(): void
    {
        $this->assertSame(800000, $this->balance());

        // 3 is cancelled already, 4 was never issued.
        $this->postJson(self::URL . '/cancel', ['ids' => [1, 3, 4], 'cancelled_on' => '2026-12-24', 'note' => 'Mail of GotIt'])
            ->assertOk()->assertJsonPath('data', ['changed' => [1], 'skipped' => 2]);

        $this->assertSame(900000, $this->balance());
        $this->assertSame(['Voucher được cancelled by GotIt ngày 24/12/2026', 'Voucher được cancelled by GotIt ngày 01/03/2026'],
            DB::table('project_gotit_voucher_transactions')->whereIn('id', [1, 3])->orderBy('id')->pluck('voucher_status')->all());

        $list = $this->getJson(self::URL . '?status=cancelled')->assertOk();
        $this->assertSame([1, 3], array_column($list->json('data'), 'id'));
        $this->assertSame(['2026-12-24', 'Lan Tran', 'Mail of GotIt', '090****881'], array_values(collect($list->json('data.0'))->only(['cancelled_on', 'cancelled_by', 'cancel_note', 'phone_number'])->all()));
        $this->assertSame(['success' => 1, 'cancelled' => 2], $list->json('meta.counts'));
        $this->assertStringNotContainsString('secret', $list->getContent());

        $this->postJson(self::URL . '/restore', ['ids' => [1, 2]])->assertOk()->assertJsonPath('data', ['changed' => [1], 'skipped' => 1]);
        $this->assertSame(800000, $this->balance());
        $this->assertNull(DB::table('project_gotit_voucher_transactions')->where('id', 1)->value('cancelled_on'));
    }

    public function test_a_pasted_list_finds_vouchers_by_order_code_or_serial(): void
    {
        $response = $this->postJson(self::URL . '/lookup', ['codes' => ['IPSOS-1', ' sn3 ', 'SN2', 'IPSOS-4', 'nothing']])->assertOk();

        // SQLite compares case-sensitively, MySQL does not.
        $this->assertSame([1, 2], array_column($response->json('data'), 'id'));
        $this->assertSame(['sn3', 'IPSOS-4', 'nothing'], $response->json('missing'));
    }

    public function test_the_list_is_searched_by_code_phone_and_project(): void
    {
        foreach (['IPSOS-2' => [2], 'SN1' => [1], '0903 412 882' => [2], 'VN2604' => [2, 1], 'R9' => []] as $term => $expected) {
            $this->assertSame($expected, array_column($this->getJson(self::URL . '?search=' . urlencode($term))->assertOk()->json('data'), 'id'), $term);
        }
    }

    public function test_a_date_in_the_future_and_other_roles_are_refused(): void
    {
        $this->postJson(self::URL . '/cancel', ['ids' => [1], 'cancelled_on' => '2026-12-25'])->assertUnprocessable();
        $this->postJson(self::URL . '/cancel', ['ids' => [], 'cancelled_on' => '2026-12-24'])->assertUnprocessable();

        Sanctum::actingAs(User::findOrFail(2));
        $this->getJson(self::URL)->assertForbidden();
        $this->postJson(self::URL . '/cancel', ['ids' => [1], 'cancelled_on' => '2026-12-24'])->assertForbidden();
        $this->assertSame(Voucher::STATUS_VOUCHER_SUCCESS, DB::table('project_gotit_voucher_transactions')->where('id', 1)->value('voucher_status'));
    }

    private function balance(): int
    {
        return (int) $this->getJson('/api/transaction-management/gotit/account/gotit/view')->assertOk()->json('balance');
    }
}
