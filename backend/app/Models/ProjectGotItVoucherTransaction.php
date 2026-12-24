<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class ProjectGotItVoucherTransaction extends Model
{
    use HasFactory;

    const STATUS_PENDING_VERIFICATION = 'Giao dịch đang chờ xác thực.';
    const STATUS_VOUCHER_SUCCESS = 'Voucher được cập nhật thành công.';
    const STATUS_VOUCHER_PENDING = 'Voucher đang chờ xác thực.';
    const STATUS_VOUCHER_ERROR = 'Voucher xác thực không thành công.';
    const STATUS_PRODUCT_NOT_ALLOWED = 'Product ID này không được phép request.';
    const STATUS_MIN_VOUCHER_E_VALUE = 'Price ID này không được phép request.';
    const STATUS_TRANSACTION_ALREADY_EXISTS = 'Voucher Ref Id đã tồn tại/ trùng lặp.';
    const STATUS_SIGNATURE_INCORRECT = 'Chữ ký không hợp lệ.';
    const STATUS_API_INCORRECT = 'API không hợp lệ.';
    const STATUS_ORDER_LIMIT_EXCEEDED = 'Giới hạn đơn hàng đã hết.';
    const STATUS_OPT_INCORRECT = 'OPT không hợp lệ.';
    const STATUS_QUANTITY_INCORRECT = 'Quantity không hợp lệ.';

    // Followed by the date. Older ones were typed by hand in the database, so only the part without accents is
    // matched: the same Vietnamese letters typed on another keyboard are different characters to LIKE.
    const STATUS_CANCELLED_PREFIX = 'Voucher được cancelled by GotIt ngày ';
    const CANCELLED_PATTERN = '%cancelled by GotIt%';

    const STATUS_TRANSACTION_FAILED = 'Giao dịch được thực hiện không qua quá trình phỏng vấn.';
    const STATUS_TRANSACTION_TEST = 'Giao dịch test đang được thực hiện';

    protected $table = 'project_gotit_voucher_transactions';

    protected $fillable = [
        'project_respondent_id',
        'transaction_ref_id',
        'transaction_ref_id_order',
        'expiry_date',
        'order_name',
        'amount',
        'voucher_link_group',
        'voucher_link_code_group',
        'voucher_serial_group',
        'voucher_code',
        'voucher_link',
        'voucher_link_code',
        'voucher_image_link',
        'voucher_cover_link',
        'voucher_serial',
        'voucher_expired_date',
        'voucher_product_id',
        'voucher_price_id',
        'voucher_value',
        'voucher_status',
        'invoice_date',
        'cancelled_on',
        'cancelled_by',
        'cancel_note',
    ];

    protected $casts = [
        'cancelled_on' => 'date:Y-m-d',
    ];

    public function scopeSuccessful(Builder $query): Builder
    {
        return $query->where('voucher_status', self::STATUS_VOUCHER_SUCCESS);
    }

    public function scopeCancelled(Builder $query): Builder
    {
        return $query->where('voucher_status', 'like', self::CANCELLED_PATTERN);
    }

    public function cancelledBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'cancelled_by');
    }

    // A gift made up of several vouchers has one link for the whole group.
    public function giftLink(): ?string
    {
        return $this->voucher_link_group ?? $this->voucher_link;
    }

    public function respondent()
    {
        return $this->belongsTo(ProjectRespondent::class, 'project_respondent_id');
    }

    public function gotitSMSTransaction()
    {
        return $this->hasOne(ProjectGotItSMSTransaction::class, 'voucher_transaction_id');
    }

    public function createGotitSMSTransaction(array $data)
    {
        return $this->gotitSmsTransaction()->create($data);
    }
}
