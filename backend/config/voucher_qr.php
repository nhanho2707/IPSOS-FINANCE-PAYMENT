<?php

return [

    // Off: staff cannot open a voucher as a QR code, and no gift can be sent that way from the Gifts page.
    'enabled' => (bool) env('VOUCHER_QR_ENABLED', false),

    // How many different vouchers one account can open as a QR code. VoucherQrAccess has the defaults, which also
    // count for an empty or zero value.
    'per_10_minutes' => env('VOUCHER_QR_PER_10_MINUTES'),
    'per_day' => env('VOUCHER_QR_PER_DAY'),

];
