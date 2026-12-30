<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\TemplateParserService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Testing\TestResponse;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class QuotationWorkflowTest extends TestCase
{
    private const CREATOR = 1;
    private const COLLEAGUE = 2;
    private const FIELD_MANAGER = 3;
    private const OUTSIDER = 4;
    private const ADMIN = 5;

    private const MIGRATIONS = [
        '2026_12_22_000001_create_quotation_events_table',
        '2026_12_22_000002_create_quotation_feedbacks_table',
        '2026_12_22_000003_add_snapshot_and_unique_version_to_quotations_table',
        '2026_12_22_000004_add_data_to_notifications_table',
    ];

    protected function setUp(): void
    {
        parent::setUp();

        config([
            'database.default' => 'sqlite',
            'database.connections.sqlite.database' => ':memory:',
            'cache.default' => 'array',
        ]);
        DB::purge('sqlite');

        $this->createTables();

        DB::table('roles')->insert([
            ['id' => 1, 'name' => 'Admin'],
            ['id' => 2, 'name' => 'Researcher'],
            ['id' => 3, 'name' => 'Field Manager'],
        ]);

        foreach ([
            self::CREATOR => ['Quang Le', 2],
            self::COLLEAGUE => ['Thu Vo', 2],
            self::FIELD_MANAGER => ['Huong Pham', 3],
            self::OUTSIDER => ['Minh Do', 2],
            self::ADMIN => ['Nhan Ho', 1],
        ] as $id => [$name, $role]) {
            DB::table('users')->insert(['id' => $id, 'name' => $name, 'email' => "user{$id}@example.com", 'password' => 'x']);
            DB::table('user_details')->insert(['user_id' => $id, 'role_id' => $role]);
        }

        DB::table('projects')->insert([
            ['id' => 1, 'internal_code' => 'VN2604', 'project_name' => 'OLD NAME'],
            ['id' => 2, 'internal_code' => 'VN2605', 'project_name' => 'OTHER PROJECT'],
        ]);
        DB::table('project_details')->insert([['project_id' => 1, 'platform' => 'ifield', 'created_user_id' => self::CREATOR], ['project_id' => 2, 'platform' => 'ifield', 'created_user_id' => self::CREATOR]]);

        foreach ([self::CREATOR, self::COLLEAGUE, self::FIELD_MANAGER] as $userId) {
            DB::table('project_permissions')->insert(['project_id' => 1, 'user_id' => $userId]);
        }

        $this->useTemplate();
    }

    public function test_a_version_goes_from_draft_to_approved_and_each_step_is_in_the_history(): void
    {
        $this->migrate();
        $id = $this->draft();

        $this->as(self::CREATOR)->step($id, 'submit')->assertOk()->assertJsonPath('data.status', 'submitted');
        $this->as(self::FIELD_MANAGER)->step($id, 'confirm-fm')->assertOk()->assertJsonPath('data.status', 'fm_confirmed');
        $this->as(self::COLLEAGUE)->step($id, 'approve')->assertOk()->assertJsonPath('data.status', 'approved');

        $events = $this->getJson($this->url('events'))->assertOk()->json('data');

        $this->assertSame(['approved', 'fm_confirmed', 'submitted', 'created'], array_column($events, 'action'));
        $this->assertSame(['Thu Vo', 'Huong Pham', 'Quang Le', 'Quang Le'], array_column($events, 'user_name'));
    }

    public function test_the_creator_cannot_approve_their_own_version_not_even_as_admin(): void
    {
        $this->migrate();

        foreach ([self::CREATOR, self::ADMIN] as $creator) {
            $id = $this->draft($creator, status: 'fm_confirmed');

            $this->as($creator)->step($id, 'approve')->assertForbidden();
            $this->assertSame('fm_confirmed', DB::table('quotations')->where('id', $id)->value('status'));
        }
    }

    public function test_the_project_is_renamed_on_approval_not_while_drafting(): void
    {
        $this->migrate();
        $id = $this->draft();

        $this->as(self::CREATOR)->putJson($this->url("{$id}/update"), ['data' => $this->filled()])->assertOk();
        $this->assertSame('OLD NAME', DB::table('projects')->where('id', 1)->value('project_name'));

        $this->step($id, 'submit')->assertOk();
        $this->as(self::FIELD_MANAGER)->step($id, 'confirm-fm')->assertOk();
        $this->assertSame('OLD NAME', DB::table('projects')->where('id', 1)->value('project_name'));

        $this->as(self::COLLEAGUE)->step($id, 'approve')->assertOk();

        $this->assertSame('BRAND HEALTH', DB::table('projects')->where('id', 1)->value('project_name'));
        $this->assertSame('OTHER PROJECT', DB::table('projects')->where('id', 2)->value('project_name'));
        $this->assertSame(['iField', 'other'], [
            DB::table('project_details')->where('project_id', 1)->value('platform'),
            DB::table('project_details')->where('project_id', 2)->value('platform') === 'ifield' ? 'other' : 'changed',
        ]);
    }

    public function test_a_code_changed_in_the_settings_reaches_every_version(): void
    {
        $this->migrate();
        $approved = $this->draft(status: 'approved');
        $confirmed = $this->draft(status: 'fm_confirmed');
        // Still as it was created from the project, with the values at the top level.
        $fresh = $this->as(self::CREATOR)->postJson('/api/project-management/projects/1/quotation', ['data' => []])->assertOk()->json('quotation.id');

        $settings = fn (array $info) => $this->as(self::ADMIN)->putJson('/api/project-management/projects/1/update-info', $info + ['project_name' => 'OLD NAME', 'symphony' => '26-01']);
        $settings(['internal_code' => '2026-0412'])->assertOk()->assertJsonPath('data.internal_code', '2026-0412');

        $versions = collect($this->getJson($this->url('versions'))->assertOk()->json('versions'))->keyBy('id');
        $this->assertSame('2026-0412', $versions[$approved]['quotation_data']['project_information']['internal_code']);
        $this->assertSame('2026-0412', $versions[$confirmed]['quotation_data']['project_information']['internal_code']);
        $this->assertSame('2026-0412', $versions[$fresh]['quotation_data']['internal_code']);
        $this->assertSame('Brand health', $versions[$confirmed]['quotation_data']['project_information']['project_name']);
        // What was approved stays on record.
        $this->assertSame('VN2604', json_decode(DB::table('quotations')->where('id', $approved)->value('data'), true)['project_information']['internal_code']);

        $events = DB::table('quotation_events')->where('action', 'code_changed')->orderBy('quotation_id')->get();
        $this->assertSame([$confirmed, $fresh], $events->pluck('quotation_id')->map(fn ($id) => (int) $id)->all());
        $this->assertSame(['from' => 'VN2604', 'to' => '2026-0412'], json_decode($events[0]->data, true));
        $this->assertSame(0, DB::table('notifications')->count());

        // Neither approving a version nor copying an old one brings the old code back.
        $copy = $this->as(self::CREATOR)->postJson($this->url("{$approved}/clone"))->assertOk()->json('data.quotation_data');
        $this->assertSame('2026-0412', $copy['project_information']['internal_code']);
        $this->as(self::COLLEAGUE)->step($confirmed, 'approve')->assertOk();
        $this->assertSame('2026-0412', DB::table('projects')->where('id', 1)->value('internal_code'));
    }

    public function test_a_name_changed_in_the_settings_reaches_every_version_and_survives_the_approval(): void
    {
        $this->migrate();
        $approved = $this->draft(status: 'approved');
        $confirmed = $this->draft(status: 'fm_confirmed');
        $fresh = $this->as(self::CREATOR)->postJson('/api/project-management/projects/1/quotation', ['data' => []])->assertOk()->json('quotation.id');

        $this->as(self::ADMIN)->putJson('/api/project-management/projects/1/update-info', ['internal_code' => 'VN2604', 'project_name' => 'Khảo sát Sữa', 'symphony' => null])->assertOk();

        $versions = collect($this->getJson($this->url('versions'))->assertOk()->json('versions'))->keyBy('id');
        $this->assertSame('Khảo sát Sữa', $versions[$approved]['quotation_data']['project_information']['project_name']);
        $this->assertSame('Khảo sát Sữa', $versions[$confirmed]['quotation_data']['project_information']['project_name']);
        $this->assertSame('Khảo sát Sữa', $versions[$fresh]['quotation_data']['project_name']);
        $this->assertSame('Brand health', json_decode(DB::table('quotations')->where('id', $approved)->value('data'), true)['project_information']['project_name']);

        $events = DB::table('quotation_events')->whereIn('action', ['code_changed', 'name_changed'])->orderBy('quotation_id')->get();
        $this->assertSame(['name_changed', 'name_changed'], $events->pluck('action')->all());
        $this->assertSame(['from' => 'Brand health', 'to' => 'Khảo sát Sữa'], json_decode($events[0]->data, true));

        $copy = $this->as(self::CREATOR)->postJson($this->url("{$approved}/clone"))->assertOk()->json('data.quotation_data');
        $this->assertSame('Khảo sát Sữa', $copy['project_information']['project_name']);
        $this->as(self::COLLEAGUE)->step($confirmed, 'approve')->assertOk();
        $this->assertSame('Khảo sát Sữa', DB::table('projects')->where('id', 1)->value('project_name'));
    }

    public function test_settings_leave_a_new_code_in_a_draft_alone_until_the_code_is_changed_there(): void
    {
        $this->migrate();
        $id = $this->draft();
        $data = $this->filled();
        $data['project_information']['internal_code'] = '2026-0500';
        $this->as(self::CREATOR)->putJson($this->url("{$id}/update"), ['data' => $data])->assertOk();
        $code = fn () => json_decode(DB::table('quotations')->where('id', $id)->value('data'), true)['project_information']['internal_code'];
        $settings = fn (string $code, string $name = 'OLD NAME') => $this->as(self::ADMIN)
            ->putJson('/api/project-management/projects/1/update-info', ['internal_code' => $code, 'project_name' => $name, 'symphony' => '26-02']);

        $settings('VN2604')->assertOk();
        $this->assertSame('2026-0500', $code());

        $settings('VN2605', 'OTHER PROJECT')->assertUnprocessable()->assertJsonPath('message', 'Project Name and Internal Code already exist.');
        $this->assertSame(['2026-0500', 'VN2604'], [$code(), DB::table('projects')->where('id', 1)->value('internal_code')]);

        $settings('2026-0600')->assertOk();
        $this->assertSame('2026-0600', $code());
        $this->as(self::OUTSIDER)->putJson('/api/project-management/projects/1/update-info', ['internal_code' => 'X', 'project_name' => 'X'])->assertForbidden();
    }

    public function test_a_code_and_name_used_by_another_project_are_refused(): void
    {
        $this->migrate();
        $id = $this->draft();
        $data = $this->filled();
        $data['project_information'] = ['internal_code' => 'VN2605', 'project_name' => 'Other project'];

        $this->as(self::CREATOR)->putJson($this->url("{$id}/update"), ['data' => $data])->assertStatus(422);
    }

    public function test_a_draft_may_be_incomplete_but_submitting_lists_what_the_template_requires(): void
    {
        $this->migrate();
        $id = $this->draft();
        $data = $this->filled();
        $data['project_information']['project_name'] = '  ';
        $data['target_group']['project_objectives'] = '<p><br></p>';

        $this->as(self::CREATOR)->putJson($this->url("{$id}/update"), ['data' => $data])->assertOk();

        $this->step($id, 'submit')
            ->assertStatus(422)
            // The CLT-only field is required too, but this is an F2F project.
            ->assertJsonPath('data.missing', ['Thông tin dự án › Tên Dự án', 'Mục tiêu › Mục tiêu dự án']);

        $this->assertSame('draft', DB::table('quotations')->where('id', $id)->value('status'));
    }

    public function test_the_first_version_counts_the_values_taken_from_the_project_and_checks_table_rows(): void
    {
        $this->migrate();
        $id = $this->draft();
        $data = ['internal_code' => 'VN2604', 'project_name' => 'Brand health', 'target_group' => ['project_objectives' => 'Track']];

        $save = fn (array $rows) => $this->as(self::CREATOR)->putJson($this->url("{$id}/update"), ['data' => $data + ['pilot_required' => $rows]])->assertOk();

        $save([['city' => 'Hà Nội', 'count' => 0], ['city' => null], ['count' => 5]]);
        $this->step($id, 'submit')->assertStatus(422)->assertJsonPath('data.missing', ['Pilot › 3 › Thành phố']);

        $save([['city' => 'Hà Nội', 'count' => 0]]);
        $this->step($id, 'submit')->assertOk();
    }

    public function test_a_first_version_without_data_starts_from_the_project(): void
    {
        $this->migrate();
        $url = '/api/project-management/projects/1/quotation';

        $version = $this->as(self::CREATOR)->postJson($url, ['data' => []])->assertOk()->json('quotation');

        $this->assertSame(1, $version['version']);
        $this->assertSame('OLD NAME', $version['quotation_data']['project_name']);
        $this->postJson($url)->assertUnprocessable();
    }

    public function test_the_project_type_chosen_in_the_quotation_decides_its_form(): void
    {
        $this->migrate();
        $id = $this->draft();
        $asked = [];
        $this->mock(TemplateParserService::class, function ($mock) use (&$asked) {
            $mock->shouldReceive('parse')->andReturnUsing(function (string $path, string $type) use (&$asked) {
                $asked[] = $type;

                return [];
            });
        });
        $form = fn () => $this->as(self::CREATOR)->getJson("/api/project-management/projects/1/quotation-template?version_id={$id}")->assertOk();
        $store = fn (array $data) => DB::table('quotations')->where('id', $id)->update(['data' => json_encode($data)]);

        $store(['project_types' => [['value' => 1, 'label' => 'F2F']]]);
        $form();
        $store(['project_types' => [['value' => 1, 'label' => 'F2F']], 'fieldwork_design' => ['project_types' => ['CLT']]]);
        $form();

        $this->assertSame(['F2F', 'CLT'], $asked);
    }

    public function test_a_project_without_a_type_asks_for_one_before_submitting(): void
    {
        $this->migrate();
        $id = $this->draft();
        $asked = null;
        $this->mock(TemplateParserService::class, function ($mock) use (&$asked) {
            $mock->shouldReceive('parse')->andReturnUsing(function (string $path, string $type) use (&$asked) {
                $asked = $type;

                return [['name' => 'timing', 'label' => 'Timing', 'type' => 'text', 'required' => false, 'hidden' => $type === '']];
            });
        });
        $form = fn () => $this->as(self::CREATOR)->getJson("/api/project-management/projects/1/quotation-template?version_id={$id}")->assertOk();
        $types = fn (array $types) => DB::table('quotations')->where('id', $id)->update(['data' => json_encode($this->filled() + ['project_types' => $types])]);

        foreach ([[], ['Online']] as $unknown) {
            $types($unknown);
            $form();
            $this->assertSame('', $asked);
            $this->step($id, 'submit')->assertStatus(422)->assertJsonPath('data.missing', ['Loại hình dự án']);
        }

        // Versions submitted long ago must stay readable.
        DB::table('quotations')->where('id', $id)->update(['status' => 'approved']);
        $form();
        $this->assertSame('F2F,CLT,HUT,CATI', $asked);
        DB::table('quotations')->where('id', $id)->update(['status' => 'draft']);

        $types(['Online', 'HUT']);
        $form();
        $this->assertSame('HUT', $asked);
        $this->step($id, 'submit')->assertOk();
    }

    public function test_a_submitted_version_keeps_its_form_and_a_draft_follows_the_template(): void
    {
        $this->migrate();
        $submitted = $this->draft();
        $this->as(self::CREATOR)->step($submitted, 'submit')->assertOk();
        $draft = $this->draft();

        $this->useTemplate('Tên mới');

        $label = fn (int $id) => $this->getJson("/api/project-management/projects/1/quotation-template?version_id={$id}")
            ->assertOk()->json('0.fields.1.label');

        $this->assertSame('Tên Dự án (*)', $label($submitted));
        $this->assertSame('Tên mới', $label($draft));

        $this->postJson($this->url("{$submitted}/withdraw"))->assertOk();
        $this->assertSame('Tên mới', $label($submitted));
    }

    public function test_withdrawing_goes_back_one_step_and_keeps_the_reason(): void
    {
        $this->migrate();
        $id = $this->draft(status: 'fm_confirmed');

        $this->as(self::CREATOR)->postJson($this->url("{$id}/withdraw"), ['reason' => 'New sample size'])
            ->assertOk()->assertJsonPath('data.status', 'submitted');
        $this->postJson($this->url("{$id}/withdraw"))->assertOk()->assertJsonPath('data.status', 'draft');
        $this->postJson($this->url("{$id}/withdraw"))->assertConflict();

        $notes = DB::table('quotation_events')->where('action', 'withdrawn')->orderBy('id')->pluck('note')->all();
        $this->assertSame(['New sample size', null], $notes);
    }

    public function test_feedback_is_kept_per_comment_and_blocks_the_confirmation_until_answered(): void
    {
        $this->migrate();
        $id = $this->draft(status: 'submitted');

        $this->as(self::FIELD_MANAGER)->putJson($this->url("{$id}/feedback"), ['section' => 'quota_control', 'content' => 'How many per age group?'])->assertOk();
        $this->putJson($this->url("{$id}/feedback"), ['section' => 'target_group', 'content' => 'Too broad'])->assertOk();
        $this->step($id, 'confirm-fm')->assertStatus(422);

        $answer = fn (string $section) => $this->as(self::CREATOR)
            ->putJson($this->url("{$id}/feedback-response"), ['section' => $section, 'status' => 'resolved', 'content' => 'Done']);

        $answer('quota_control')->assertOk();
        $answer('unknown')->assertNotFound();
        $this->as(self::FIELD_MANAGER)->step($id, 'confirm-fm')->assertStatus(422);

        $feedbacks = $answer('target_group')->assertOk()->json('data.feedbacks');
        $this->assertSame(['feedback', 'response'], array_column($feedbacks['quota_control'], 'type'));
        $this->assertSame('Huong Pham', $feedbacks['quota_control'][0]['user_name']);
        $this->assertSame('resolved', $feedbacks['quota_control'][1]['status']);

        $this->as(self::FIELD_MANAGER)->step($id, 'confirm-fm')->assertOk();
    }

    public function test_operations_are_locked_once_the_version_is_approved(): void
    {
        $this->migrate();
        $payload = ['data' => ['daily_interview_target' => 65, 'target_for_interviewers' => 6, 'interviewers_per_supervisor' => 10, 'estimate_cost' => [['name' => 'Field']]]];
        $open = $this->draft(status: 'submitted');
        $approved = $this->draft(status: 'approved');
        $url = fn (int $id) => "/api/project-management/projects/1/versions/{$id}/operations/store";

        $this->as(self::FIELD_MANAGER)->postJson($url($open), $payload)
            ->assertOk()->assertJsonPath('data.operations_data.estimate_cost.0.name', 'Field');
        $this->postJson($url($approved), $payload)->assertConflict();
        $this->as(self::CREATOR)->postJson($url($open), $payload)->assertForbidden();

        $this->assertSame([$open], DB::table('operations')->pluck('quotation_id')->map(fn ($id) => (int) $id)->all());
    }

    public function test_only_members_of_the_project_and_admins_reach_its_quotations(): void
    {
        $this->migrate();
        $id = $this->draft();

        $this->as(self::OUTSIDER)->getJson($this->url('versions'))->assertForbidden();
        $this->step($id, 'submit')->assertForbidden();
        $this->as(self::ADMIN)->getJson($this->url('versions'))->assertOk();
        $this->getJson('/api/project-management/projects/99/quotation/versions')->assertNotFound();

        // A version is only found through its own project.
        $this->putJson("/api/project-management/projects/2/quotation/{$id}/submit")->assertNotFound();
        $this->getJson("/api/project-management/projects/2/versions/{$id}/operations")->assertNotFound();
        $this->step(999, 'approve')->assertNotFound();
    }

    public function test_the_field_manager_cannot_edit_and_sees_no_drafts(): void
    {
        $this->migrate();
        $draft = $this->draft();
        $submitted = $this->draft(status: 'submitted');

        $this->as(self::FIELD_MANAGER)->putJson($this->url("{$draft}/update"), ['data' => $this->filled()])->assertForbidden();
        $this->postJson($this->url("{$submitted}/withdraw"))->assertForbidden();
        $this->postJson($this->url("{$submitted}/clone"))->assertForbidden();
        $this->assertSame([$submitted], array_column($this->getJson($this->url('versions'))->json('versions'), 'id'));
    }

    public function test_new_versions_count_up_and_the_last_draft_is_replaced_when_deleted(): void
    {
        $this->migrate();
        $first = $this->draft();

        $copy = $this->as(self::CREATOR)->postJson($this->url("{$first}/clone"))->assertOk()->json('data');
        $this->assertSame(2, $copy['version']);
        $this->assertTrue($copy['created_by_me']);
        $this->assertSame(['from_version' => 1], json_decode(DB::table('quotation_events')->where('quotation_id', $copy['id'])->value('data'), true));

        $this->deleteJson($this->url("{$copy['id']}/destroy"))->assertOk();
        $this->deleteJson($this->url("{$first}/destroy"))->assertOk();

        $left = DB::table('quotations')->get();
        $this->assertCount(1, $left);
        $this->assertSame('OLD NAME', json_decode($left[0]->data, true)['project_name']);
        $this->assertSame(2, DB::table('quotation_events')->where('action', 'deleted')->count());

        $this->expectException(\Illuminate\Database\UniqueConstraintViolationException::class);
        DB::table('quotations')->insert(['project_id' => 1, 'version' => $left[0]->version, 'data' => '{}', 'status' => 'draft', 'created_user_id' => 1]);
    }

    public function test_the_migrations_keep_old_feedback_and_separate_duplicate_versions(): void
    {
        $base = ['project_id' => 1, 'data' => '{}', 'status' => 'approved', 'created_user_id' => self::CREATOR, 'created_at' => '2026-10-01 01:00:00', 'updated_at' => '2026-10-09 01:00:00'];
        $old = ['content' => 'First note', 'user_id' => 3, 'user_name' => 'Huong Pham', 'updated_at' => '2026-10-02T03:00:00+00:00',
            0 => ['type' => 'response', 'status' => 'resolved', 'content' => null, 'user_id' => 999, 'user_name' => 'Left Company', 'created_at' => '2026-10-03T03:00:00+00:00']];
        $new = [['type' => 'feedback', 'content' => 'Second', 'user_id' => 3, 'user_name' => 'Huong Pham', 'created_at' => '2026-10-04T10:00:00+07:00']];

        DB::table('quotations')->insert($base + ['id' => 1, 'version' => 1, 'feedbacks' => json_encode(['target_group' => $old, 'quota_control' => $new]), 'approved_user_id' => 5, 'approved_at' => '2026-10-08 01:00:00']);
        DB::table('quotations')->insert($base + ['id' => 2, 'version' => 2]);
        DB::table('quotations')->insert($base + ['id' => 3, 'version' => 2]);

        $this->migrate();

        $rows = DB::table('quotation_feedbacks')->orderBy('id')->get();
        $this->assertSame(['First note', null, 'Second'], $rows->pluck('content')->all());
        $this->assertSame(['feedback', 'response', 'feedback'], $rows->pluck('type')->all());
        $this->assertSame([3, null, 3], $rows->pluck('user_id')->all());
        $this->assertSame('Left Company', $rows[1]->user_name);
        $this->assertSame('2026-10-04 03:00:00', $rows[2]->created_at);
        $this->assertNotNull(DB::table('quotations')->where('id', 1)->value('feedbacks'));

        $this->assertSame([1 => 1, 2 => 2, 3 => 3], DB::table('quotations')->pluck('version', 'id')->all());
        $this->assertSame(['created', 'approved'], DB::table('quotation_events')->where('quotation_id', 1)->orderBy('id')->pluck('action')->all());
        $this->assertSame(['created', 'renumbered'], DB::table('quotation_events')->where('quotation_id', 3)->orderBy('id')->pluck('action')->all());
    }

    public function test_everyone_on_the_project_is_told_about_a_step_except_whoever_did_it(): void
    {
        $this->migrate();
        DB::table('roles')->insert(['id' => 4, 'name' => 'Scripter']);
        DB::table('users')->insert([
            ['id' => 6, 'name' => 'Sam Scripter', 'email' => 'user6@example.com', 'password' => 'x', 'is_active' => true],
            ['id' => 7, 'name' => 'Left Company', 'email' => 'user7@example.com', 'password' => 'x', 'is_active' => false],
        ]);
        DB::table('user_details')->insert([['user_id' => 6, 'role_id' => 4], ['user_id' => 7, 'role_id' => 2]]);
        DB::table('project_permissions')->insert([['project_id' => 1, 'user_id' => 6], ['project_id' => 1, 'user_id' => 7]]);
        $id = $this->draft();

        $this->assertSame(0, DB::table('notifications')->count(), 'a new draft is not announced');

        $this->as(self::CREATOR)->step($id, 'submit')->assertOk();
        $this->assertSame([self::COLLEAGUE, self::FIELD_MANAGER], $this->notified('quotation_submitted'));

        $this->as(self::FIELD_MANAGER)->step($id, 'confirm-fm')->assertOk();
        $this->assertSame([self::CREATOR, self::COLLEAGUE], $this->notified('quotation_fm_confirmed'));

        $this->as(self::CREATOR)->postJson($this->url("{$id}/withdraw"), ['reason' => 'Thêm tỉnh'])->assertOk();
        $this->postJson($this->url("{$id}/withdraw"))->assertOk();
        $this->assertSame([2, 2, 3, 3], $this->notified('quotation_withdrawn'));

        // The Field Manager never saw the draft, so its removal says nothing to them.
        $this->deleteJson($this->url("{$id}/destroy"))->assertOk();
        $this->assertSame([self::COLLEAGUE], $this->notified('quotation_deleted'));

        $list = $this->as(self::FIELD_MANAGER)->getJson('/api/notifications')->assertOk()->json();
        $this->assertSame(['quotation_withdrawn', 'quotation_withdrawn', 'quotation_submitted'], array_column($list['data'], 'type'));
        $this->assertSame('Thêm tỉnh', $list['data'][1]['data']['note']);
        $this->assertSame(['actor' => 'Quang Le', 'version' => 1, 'internal_code' => 'VN2604', 'project_name' => 'OLD NAME'], $list['data'][2]['data']);
        $this->assertSame("/project-management/projects/1/quotation?version={$id}", $list['data'][2]['url']);
        $this->assertSame(3, $list['meta']['unread']);
    }

    public function test_an_admin_who_created_a_version_without_being_assigned_is_told_too(): void
    {
        $this->migrate();
        $id = $this->draft(self::ADMIN, 'submitted');

        $this->as(self::FIELD_MANAGER)->step($id, 'confirm-fm')->assertOk();

        $this->assertSame([self::CREATOR, self::COLLEAGUE, self::ADMIN], $this->notified('quotation_fm_confirmed'));
    }

    public function test_comments_add_up_in_one_notification_until_it_is_read(): void
    {
        $this->migrate();
        $id = $this->draft();
        $this->as(self::CREATOR)->step($id, 'submit')->assertOk();

        $comment = fn (string $section, string $content) => $this->as(self::FIELD_MANAGER)
            ->putJson($this->url("{$id}/feedback"), ['section' => $section, 'content' => $content])->assertOk();
        $mine = fn () => collect($this->as(self::CREATOR)->getJson('/api/notifications')->assertOk()->json('data'))->where('type', 'quotation_feedback_added')->values();

        $comment('project_information', 'Which client?');
        $this->assertSame('Thông tin dự án', $mine()[0]['data']['section']);

        $comment('target_group', 'Too broad');
        $comment('target_group', 'Still too broad');
        $this->assertCount(1, $mine());
        $this->assertSame([3, 'Still too broad'], [$mine()[0]['data']['count'], $mine()[0]['data']['note']]);

        $this->putJson("/api/notifications/{$mine()[0]['id']}/read")->assertOk()->assertJsonPath('count', 0);
        $comment('project_information', 'And the pitch number?');
        $this->assertCount(2, $mine());
        $this->assertArrayNotHasKey('count', $mine()[0]['data']);
        // Someone who has read nothing still has one.
        $this->assertSame(1, DB::table('notifications')->where(['user_id' => self::COLLEAGUE, 'type' => 'quotation_feedback_added'])->count());
    }

    public function test_notifications_belong_to_one_user(): void
    {
        $this->migrate();
        $id = $this->draft();
        $this->as(self::CREATOR)->step($id, 'submit')->assertOk();
        $theirs = DB::table('notifications')->where('user_id', self::COLLEAGUE)->value('id');

        $this->as(self::FIELD_MANAGER)->putJson("/api/notifications/{$theirs}/read")->assertNotFound();
        $this->putJson('/api/notifications/read-all')->assertOk()->assertJsonPath('count', 0);
        $this->as(self::COLLEAGUE)->getJson('/api/notifications/unread-count')->assertOk()->assertJsonPath('count', 1);
        $this->getJson('/api/notifications?per_page=500')->assertUnprocessable();
    }

    /** @return list<int> */
    private function notified(string $type): array
    {
        return DB::table('notifications')->where('type', $type)->orderBy('user_id')->pluck('user_id')->map(fn ($id) => (int) $id)->all();
    }

    private function as(int $userId): self
    {
        Sanctum::actingAs(User::findOrFail($userId));

        return $this;
    }

    private function step(int $id, string $step): TestResponse
    {
        return $this->putJson($this->url("{$id}/{$step}"));
    }

    private function url(string $path): string
    {
        return "/api/project-management/projects/1/quotation/{$path}";
    }

    private function filled(): array
    {
        return [
            'project_information' => ['internal_code' => 'VN2604', 'project_name' => 'Brand health'],
            'target_group' => ['project_objectives' => '<p>Track the brand</p>'],
            'fieldwork_design' => ['platform' => 'iField'],
        ];
    }

    private function draft(int $creator = self::CREATOR, string $status = 'draft'): int
    {
        return \App\Models\Quotation::startVersion(\App\Models\Project::findOrFail(1), $this->filled(), $creator)
            ->forceFill(['status' => $status])->save() ? (int) DB::table('quotations')->max('id') : 0;
    }

    private function useTemplate(string $nameLabel = 'Tên Dự án (*)'): void
    {
        $field = fn (string $name, string $label, bool $hidden = false) => ['name' => $name, 'label' => $label, 'type' => 'text', 'required' => true, 'hidden' => $hidden];

        $this->mock(TemplateParserService::class, fn ($mock) => $mock->shouldReceive('parse')->andReturn([
            ['name' => 'project_information', 'label' => 'Thông tin dự án', 'type' => 'section', 'required' => true, 'hidden' => false, 'fields' => [
                $field('internal_code', 'Project No.'),
                $field('project_name', $nameLabel),
                $field('research_type', 'CLT only', hidden: true),
            ]],
            ['name' => 'target_group', 'label' => 'Mục tiêu', 'type' => 'section', 'required' => true, 'hidden' => false, 'fields' => [$field('project_objectives', 'Mục tiêu dự án')]],
            ['name' => 'pilot_required', 'label' => 'Pilot', 'type' => 'repeater', 'required' => false, 'hidden' => false, 'fields' => [
                $field('city', 'Thành phố'),
                ['required' => false] + $field('count', 'Số lượng'),
            ]],
        ]));
    }

    private function migrate(): void
    {
        foreach (self::MIGRATIONS as $migration) {
            (require database_path("migrations/{$migration}.php"))->up();
        }
    }

    private function createTables(): void
    {
        // The full migration set does not run on SQLite, so build the tables these endpoints touch.
        $tables = [
            'roles' => fn (Blueprint $t) => [$t->string('name')],
            'users' => fn (Blueprint $t) => [$t->string('name'), $t->string('email'), $t->string('password'), $t->boolean('is_active')->default(true)],
            'user_details' => fn (Blueprint $t) => [$t->foreignId('user_id'), $t->foreignId('role_id')],
            'projects' => fn (Blueprint $t) => [$t->string('internal_code'), $t->string('project_name'), $t->boolean('disabled')->default(false)],
            'project_details' => fn (Blueprint $t) => [$t->foreignId('project_id'), $t->string('platform')->nullable(), $t->text('project_objectives')->nullable(), $t->string('symphony')->nullable(), $t->date('planned_field_start')->nullable(), $t->date('planned_field_end')->nullable(), $t->foreignId('created_user_id')->nullable()],
            'project_permissions' => fn (Blueprint $t) => [$t->foreignId('project_id'), $t->foreignId('user_id')],
            'project_types' => fn (Blueprint $t) => [$t->string('name')],
            'project_project_types' => fn (Blueprint $t) => [$t->foreignId('project_id'), $t->foreignId('project_type_id')],
            'teams' => fn (Blueprint $t) => [$t->string('name')],
            'project_teams' => fn (Blueprint $t) => [$t->foreignId('project_id'), $t->foreignId('team_id')],
            'project_provinces' => fn (Blueprint $t) => [$t->foreignId('project_id'), $t->foreignId('province_id')],
            'project_respondents' => fn (Blueprint $t) => [$t->foreignId('project_id'), $t->string('environment')->nullable()],
            'project_employees' => fn (Blueprint $t) => [$t->foreignId('project_id'), $t->foreignId('employee_id')],
            'employees' => fn (Blueprint $t) => [$t->string('employee_id')],
            'notifications' => fn (Blueprint $t) => [$t->foreignId('user_id'), $t->foreignId('project_id'), $t->foreignId('created_by'), $t->string('type'), $t->text('message'), $t->string('url')->nullable(), $t->timestamp('read_at')->nullable()],
            'operations' => fn (Blueprint $t) => [$t->foreignId('quotation_id'), $t->json('data'), $t->string('status'), $t->foreignId('created_user_id'), $t->foreignId('updated_user_id')->nullable(), $t->foreignId('approved_user_id')->nullable(), $t->timestamp('approved_at')->nullable()],
            'quotations' => fn (Blueprint $t) => [
                $t->foreignId('project_id'), $t->json('data'), $t->json('feedbacks')->nullable(), $t->integer('version'), $t->string('status')->default('draft'),
                $t->foreignId('created_user_id'), $t->foreignId('updated_user_id')->nullable(), $t->foreignId('submitted_user_id')->nullable(),
                $t->foreignId('approved_user_id')->nullable(), $t->timestamp('approved_at')->nullable(),
                $t->foreignId('fm_confirmed_user_id')->nullable(), $t->timestamp('fm_confirmed_at')->nullable(),
            ],
        ];

        foreach ($tables as $name => $columns) {
            Schema::create($name, function (Blueprint $table) use ($columns) {
                $table->id();
                $columns($table);
                $table->timestamps();
            });
        }
    }
}
