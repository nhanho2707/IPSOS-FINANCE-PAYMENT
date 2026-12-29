<?php

return [

    // How many different vouchers one account can open as a QR code. VoucherQrAccess has the defaults, which also
    // count for an empty or zero value.
    'per_10_minutes' => env('VOUCHER_QR_PER_10_MINUTES'),
    'per_day' => env('VOUCHER_QR_PER_DAY'),

];
