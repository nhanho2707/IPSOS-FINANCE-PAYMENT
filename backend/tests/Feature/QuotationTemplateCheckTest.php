<?php

namespace Tests\Feature;

use App\Services\QuotationTemplateService;
use App\Services\TemplateCheckService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use PhpOffice\PhpSpreadsheet\IOFactory;
use PhpOffice\PhpSpreadsheet\Spreadsheet;
use PhpOffice\PhpSpreadsheet\Writer\Xlsx;
use Tests\TestCase;

class QuotationTemplateCheckTest extends TestCase
{
    private const FIELDS = ['field_name', 'label', 'type', 'required', 'default_value', 'config_key', 'options_key', 'project_types'];
    private const CONFIG = ['group_key', 'field_name', 'label', 'placeholder', 'type', 'required', 'default_value', 'options_key', 'project_types'];

    private string $path;

    protected function setUp(): void
    {
        parent::setUp();

        config(['database.default' => 'sqlite', 'database.connections.sqlite.database' => ':memory:']);
        DB::purge('sqlite');

        Schema::create('quotations', function (Blueprint $table) {
            $table->id();
            $table->json('data');
        });
        foreach (['industries', 'categories', 'subcategories', 'project_types', 'interview_methods', 'provinces'] as $name) {
            Schema::create($name, fn (Blueprint $table) => $table->id());
        }

        $this->path = tempnam(sys_get_temp_dir(), 'template') . '.xlsx';
    }

    protected function tearDown(): void
    {
        @unlink($this->path);

        parent::tearDown();
    }

    public function test_the_live_template_has_no_mistakes(): void
    {
        $result = (new TemplateCheckService())->check(QuotationTemplateService::path());

        $this->assertSame([], $result['errors']);
        $this->assertContains('project_name', $result['fields']['project_information']);
    }

    public function test_only_the_fields_that_are_really_needed_are_required_in_the_live_template(): void
    {
        $rows = IOFactory::load(QuotationTemplateService::path())->getSheetByName('CONFIG')->toArray();
        $required = array_column(array_filter($rows, fn ($row) => $row[5] == 1 && in_array($row[0], ['project_information_config', 'target_group_config', 'fieldwork_design_config'])), 1);

        $this->assertSame(['iquote_link', 'pitch_number', 'internal_code', 'project_name', 'client_name', 'bu_research_team', 'project_objectives', 'platform'], $required);
    }

    public function test_typing_mistakes_are_reported_with_their_row(): void
    {
        $this->template(
            [
                ['info', 'Info', 'section', 1, null, 'info_config', null, 'F2F'],
                ['info', 'Again', 'section', 1, null, 'nothing_config', null, 'F2F,CLTT'],
            ],
            [
                ['info_config', 'name', 'Name', null, 'txt', 1, null, null, 'F2F'],
                ['info_config', 'gender', 'Gender', null, 'single-select', 'yes', null, 'excel:gendr', 'F2F'],
                ['info_config', 'gender', 'Gender', null, 'radio', 0, null, 'db:missing_table', 'F2F'],
            ],
            [['gender', 1, 'Nam'], ['gender', 0, 'Nữ']]
        );

        $errors = implode("\n", (new TemplateCheckService())->check($this->path)['errors']);

        foreach ([
            'SELECT row 3 (gender)',
            'FIELDS row 3 (info): the code is used twice',
            'unknown project type "CLTT"',
            'no CONFIG rows for config_key "nothing_config"',
            'CONFIG row 2 (info.name): type "txt" cannot be shown here',
            'required must be 0 or 1, not "yes"',
            'the SELECT sheet has no list "gendr"',
            'CONFIG row 4 (info.gender): the code is used twice in this section',
            'database table "missing_table" does not exist',
        ] as $expected) {
            $this->assertStringContainsString($expected, $errors);
        }

        $this->artisan('quotation:check-template', ['--file' => $this->path])->assertFailed();
    }

    public function test_a_renamed_code_is_reported_while_saved_quotations_still_use_it(): void
    {
        $this->template(
            [['info', 'Info', 'section', 1, null, 'info_config', null, 'F2F']],
            [['info_config', 'full_name', 'Name', null, 'text', 1, null, null, 'F2F']],
            [['gender', 1, 'Nam']]
        );
        DB::table('quotations')->insert([
            ['data' => json_encode(['info' => ['name' => 'A'], 'project_types' => [['label' => 'F2F', 'value' => 1]], 'platform' => 'ifield'])],
            ['data' => json_encode(['info' => ['name' => 'B', 'full_name' => 'B'], 'gone' => [['x' => 1]]])],
        ]);

        $this->artisan('quotation:check-template', ['--file' => $this->path])
            ->expectsOutputToContain('2 saved quotation(s) hold values for "info.name"')
            ->expectsOutputToContain('1 saved quotation(s) hold values for "gone"')
            ->expectsOutputToContain('No errors found.')
            ->assertSuccessful();
    }

    private function template(array $fields, array $config, array $select): void
    {
        $book = new Spreadsheet();
        $book->removeSheetByIndex(0);

        foreach (['FIELDS' => [self::FIELDS, ...$fields], 'CONFIG' => [self::CONFIG, ...$config], 'SELECT' => [['key', 'value', 'label'], ...$select]] as $name => $rows) {
            $book->createSheet()->setTitle($name)->fromArray($rows, null, 'A1', true);
        }

        (new Xlsx($book))->save($this->path);
    }
}
