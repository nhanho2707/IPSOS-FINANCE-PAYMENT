<?php

namespace App\Providers;

use App\Models\User;
use App\Services\TelescopeRedactor;
use Illuminate\Support\Facades\Gate;
use Laravel\Telescope\IncomingEntry;
use Laravel\Telescope\Telescope;
use Laravel\Telescope\TelescopeApplicationServiceProvider;

class TelescopeServiceProvider extends TelescopeApplicationServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        $this->hideSensitiveRequestDetails();

        Telescope::filter(function (IncomingEntry $entry) {
            // Also with APP_ENV=local, where hideSensitiveRequestDetails() does nothing.
            app(TelescopeRedactor::class)->redact($entry);

            // luôn show lỗi quan trọng
            if (
                $entry->isReportableException() ||
                $entry->isFailedRequest() ||
                $entry->isFailedJob()
            ) {
                return true;
            }

            // chỉ log API request
            if ($entry->type === 'request') {
                return str_contains($entry->content['uri'] ?? '', '/api');
            }

            return false;
        });
    }

    /**
     * Prevent sensitive request details from being logged by Telescope.
     */
    protected function hideSensitiveRequestDetails(): void
    {
        if ($this->app->environment('local')) {
            return;
        }

        Telescope::hideRequestParameters(['_token']);

        Telescope::hideRequestHeaders([
            'cookie',
            'x-csrf-token',
            'x-xsrf-token',
        ]);
    }

    /**
     * Register the Telescope gate.
     *
     * This gate determines who can access Telescope in non-local environments.
     */
    protected function gate(): void
    {
        Gate::define('viewTelescope', function ($user = null) {
            return app()->environment('local');
        });
    }
}
