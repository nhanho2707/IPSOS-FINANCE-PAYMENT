<?php

namespace App\Console\Commands;

use App\Services\QuotationTemplateService;
use App\Services\TemplateCheckService;
use Illuminate\Console\Command;

class CheckQuotationTemplate extends Command
{
    protected $signature = 'quotation:check-template
                            {--file= : Check this Excel file instead, e.g. before copying it over the live one}';

    protected $description = 'Check the quotation form template (Excel) for mistakes and for field codes that saved quotations still use';

    public function handle(TemplateCheckService $checker): int
    {
        $path = $this->option('file') ?: QuotationTemplateService::path();
        $result = $checker->check($path);

        $this->line("Checking {$path}");

        foreach ($result['errors'] as $error) {
            $this->error($error);
        }

        foreach ($result['warnings'] as $warning) {
            $this->warn($warning);
        }

        if ($result['fields']) {
            foreach ($checker->orphanedCodes($result['fields']) as $code => $count) {
                $this->warn("{$count} saved quotation(s) hold values for \"{$code}\", which the template does not have. If the code was renamed, change it back and rename the label instead.");
            }
        }

        if ($result['errors']) {
            $this->line(count($result['errors']) . ' error(s) found.');

            return self::FAILURE;
        }

        $this->info('No errors found.');

        return self::SUCCESS;
    }
}
