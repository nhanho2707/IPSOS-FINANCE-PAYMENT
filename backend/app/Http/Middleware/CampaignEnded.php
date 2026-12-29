<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Switches off the public endpoints of a campaign that is over, before anything in them runs.
 */
class CampaignEnded
{
    public function handle(Request $request, Closure $next): Response
    {
        // The same shape as the other refusals of these endpoints: respondent pages and survey scripts show "error".
        return response()->json([
            'status_code' => 400,
            'error' => 'Chương trình tặng voucher đã kết thúc.',
        ]);
    }
}
