<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Contracts\Cache\Lock;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;
use App\Constants\TransactionStatus;

class ProjectRespondent extends Model
{
    use HasFactory;

    const STATUS_RESPONDENT_PENDING =           'Đang chờ xử lý kết quả khảo sát / đợi xác nhận điều kiện nhận quà.';
    const STATUS_RESPONDENT_QUALIFIED =         'Đủ điều kiện nhận quà.';
    const STATUS_RESPONDENT_WAITING_FOR_GIFT =  'Đang đợi được phát quà.';
    const STATUS_RESPONDENT_GIFT_DISPATCHED =   'Quà đã được gửi đi (giao hàng / phát tại điểm khảo sát).';
    const STATUS_RESPONDENT_GIFT_RECEIVED =     'Đã nhận quà.';
    const STATUS_RESPONDENT_GIFT_NOT_RECEIVED = 'Quà đã được gửi nhưng đáp viên chưa nhận được.';
    const STATUS_RESPONDENT_GIFT_PARTIAL =      'Quà tặng chưa được nhận đầy đủ để gửi cho đáp viên do lỗi từ hệ thống.';
    const STATUS_RESPONDENT_DISQUALIFIED =      'Không đủ điều kiện nhận quà.';
    const STATUS_RESPONDENT_DUPLICATE =         'Trùng thông tin / khảo sát đã được thực hiện trước đó.';     
    const STATUS_RESPONDENT_CANCELLED =         'Khảo sát bị hủy / không hoàn thành.'; 
    const STATUS_RESPONDENT_REJECTED =          'Đáp viên từ chối nhận quà.';
    const STATUS_RESPONDENT_GIFT_TEMPORARY_ERROR = 'Hệ thống gặp sự cố tạm thời.';
    const STATUS_API_FAILED                       = 'Call API thất bại.';

    const ERROR_CANNOT_STORE_RESPONDENT =                 'Đáp viên không thể lưu.';
    const ERROR_INVALID_RESPONDENT_STATUS_FOR_UPDATE =    'Đáp viên không hợp lệ để cập nhật trạng thái.';
    const ERROR_DUPLICATE_RESPONDENT =                    'Đáp viên đã tồn tại.';
    const ERROR_DUPLICATE_RESPONDENTID =                  'Thông tin đáp viên đã được ghi nhận trong hệ thống trước đó.';
    const ERROR_DUPLICATE_RESPONDENT_PHONE_NUMBER =       'Số điện thoại của đáp viên đã được ghi nhận trong hệ thống trước đó.';
    const ERROR_INVALID_RESPONDENT_PHONE_NUMBER =         'Số điệnt thoại của đáp viên không đúng.';
    const ERROR_RESPONDENT_GIFT_RECEIVED =                'Đáp viên đã nhận quà, không thể thao tác lại.';
    const ERROR_SMS_SEND_FAILED =                         'Gửi tin nhắn không thành công.';
    const ERROR_INVALID_INTERVIEWERURL =                  'Liên kết phỏng vấn không hợp lệ. Vui lòng sử dụng link được hệ thống cung cấp. Nếu bạn đã chỉnh sửa hoặc thay đổi thông tin trong đường link, vui lòng truy cập lại link gốc từ hệ thống.';
    const ERROR_RESPONDENT_GIFT_SYSTEM =                  'Chúng tôi gặp sự cố kỹ thuật khi gửi quà. Sau khi kiểm tra hệ thống, quà sẽ được gửi lại tới bạn.';
    const ERROR_RESPONDENT_GIFT_TEMPORARY =               'Hệ thống gặp sự cố tạm thời, vui lòng kiểm tra lại thiết bị (kết nối mạng,...) và thử thực hiện lại.';
    const ERROR_RESPONDENT_GIFT_INSUFFICIENT_BALANCE =    'Tài khoản dịch vụ quà tặng tạm thời không đủ số dư. Vui lòng liên hệ Admin để được hỗ trợ.';
    const ERROR_MOBILE_NETWORK_NOT_SUPPORTED =            'Dịch vụ hiện không hỗ trợ đối với số điện thoại thuộc nhà mạng này.';
    const ERROR_GIFT_ALREADY_DELIVERED =                  'Đáp viên đã nhận quà qua %s trước đó, hệ thống không gửi thêm quà.';

    const ERROR_EMAIL_REQUIRED =                          'Chưa có địa chỉ email để gửi quà.';
    const ERROR_EMAIL_NOT_CONFIGURED =                    'Hệ thống chưa cấu hình gửi email nên chưa mua quà. Vui lòng liên hệ Admin.';
    const ERROR_EMAIL_SEND_FAILED =                       'Đã mua quà nhưng gửi email không thành công.';

    const ERROR_QR_DISABLED =                             'Gửi quà bằng mã QR đang tạm tắt nên chưa mua quà. Vui lòng sửa cách gửi sang SMS hoặc email.';
    const ERROR_GIFT_CHANGED =                            'Thông tin quà của đáp viên này vừa được sửa. Vui lòng tải lại trang.';
    const ERROR_VOUCHER_CANCELLED =                       'Voucher GotIt của đáp viên này đã bị huỷ. Vui lòng liên hệ Admin.';

    // The survey scripts read 501–503 as "gift already recorded" and let the interviewer finish,
    // so a second request after a gift went out through the other provider answers in that range.
    const CODE_GIFT_ALREADY_DELIVERED = 502;

    const DELIVERY_SMS = 'sms';
    const DELIVERY_QR = 'qr';
    const DELIVERY_EMAIL = 'email';
    const DELIVERY_METHODS = [self::DELIVERY_SMS, self::DELIVERY_QR, self::DELIVERY_EMAIL];

    // Both providers sell multiples of 10,000 VND. The maximum is there to catch a mistyped amount in an import file.
    const GIFT_AMOUNT_STEP = 10_000;
    const GIFT_AMOUNT_MAX = 5_000_000;

    protected $table = "project_respondents";

    protected $fillable = [
        'project_id',
        'location_id',
        'shell_chainid',
        'respondent_id',
        'employee_id',
        'province_id',
        'interview_start',
        'interview_end',
        'respondent_phone_number',
        'phone_number',
        'email',
        'service_type',
        'delivery_method',
        'service_code',
        'reject_message',
        'price_level',
        'gift_amount',
        'gift_note',
        'created_by',
        'edited_by',
        'edited_at',
        'channel',
        'status',
        'environment',
    ];

    protected $casts = [
        'edited_at' => 'datetime',
    ];

    public const STATUSES = [
        self::STATUS_RESPONDENT_PENDING,
        self::STATUS_RESPONDENT_QUALIFIED,
        self::STATUS_RESPONDENT_WAITING_FOR_GIFT,
        self::STATUS_RESPONDENT_GIFT_DISPATCHED,
        self::STATUS_RESPONDENT_GIFT_RECEIVED,
        self::STATUS_RESPONDENT_DISQUALIFIED,
        self::STATUS_RESPONDENT_DUPLICATE,
        self::STATUS_RESPONDENT_CANCELLED,
        self::STATUS_RESPONDENT_REJECTED,
    ];

    // The Gifts page groups the stored statuses into four. Anything that is not received, still waiting
    // or refused (provider errors, partial gifts, cancelled surveys...) is shown as failed.
    public const GIFT_STATUS_SUCCESS = 'success';
    public const GIFT_STATUS_PENDING = 'pending';
    public const GIFT_STATUS_REFUSED = 'refused';
    public const GIFT_STATUS_FAILED = 'failed';

    public const GIFT_STATUSES = [
        self::GIFT_STATUS_PENDING,
        self::GIFT_STATUS_SUCCESS,
        self::GIFT_STATUS_FAILED,
        self::GIFT_STATUS_REFUSED,
    ];

    private const GIFT_STATUS_SOURCES = [
        self::GIFT_STATUS_SUCCESS => self::STATUS_RESPONDENT_GIFT_RECEIVED,
        self::GIFT_STATUS_PENDING => self::STATUS_RESPONDENT_PENDING,
        self::GIFT_STATUS_REFUSED => self::STATUS_RESPONDENT_REJECTED,
    ];

    // A test respondent's gift is marked as received without calling Vinnet or GotIt.
    const ENVIRONMENT_LIVE = 'live';
    const ENVIRONMENT_TEST = 'test';

    // Interviewer and location codes of the real field teams; anything else is a test or a pilot.
    const FIELD_CODE_PREFIXES = ['hn', 'sg', 'dn', 'ct', 'ma'];

    /**
     * The single rule for live versus test, used when respondents are imported or created from an
     * interview link and again when a gift is sent.
     *
     * With $codesOptional (imported with an amount of their own) an empty code is not held against them, because
     * those files have no interviewer or location; a code that is given still counts.
     */
    public static function environmentFor(?string $projectStatus, ?string $employeeCode, ?string $locationId, bool $codesOptional = false): string
    {
        $isFieldCode = fn (?string $code) => ($codesOptional && blank($code))
            || in_array(substr(strtolower((string) $code), 0, 2), self::FIELD_CODE_PREFIXES, true);

        if (in_array($projectStatus, [Project::STATUS_IN_COMING, Project::STATUS_ON_HOLD], true)) {
            return self::ENVIRONMENT_TEST;
        }

        if ($projectStatus === Project::STATUS_ON_GOING && !$isFieldCode($employeeCode)) {
            return self::ENVIRONMENT_TEST;
        }

        // Covers an empty location and the "_defaultsp" placeholder too.
        if (!$isFieldCode($locationId)) {
            return self::ENVIRONMENT_TEST;
        }

        return self::ENVIRONMENT_LIVE;
    }

    /**
     * Live or test against the project as it is now. The stored value is only what applied when the
     * respondent was created, e.g. imported while the project was still Upcoming.
     */
    public function currentEnvironment(): string
    {
        return self::environmentFor($this->project?->projectDetails?->status, $this->employee?->employee_id, $this->location_id, $this->gift_amount !== null);
    }

    public function syncEnvironment(): string
    {
        $environment = $this->currentEnvironment();

        if ($this->environment !== $environment) {
            Log::info("Respondent {$this->id}: environment {$this->environment} -> {$environment} (project status now {$this->project?->projectDetails?->status})");
            $this->update(['environment' => $environment]);
        }

        return $environment;
    }

    public static function giftStatus(?string $status): string
    {
        $giftStatus = array_search($status, self::GIFT_STATUS_SOURCES, true);

        return $giftStatus === false ? self::GIFT_STATUS_FAILED : $giftStatus;
    }

    public function scopeWithGiftStatus(Builder $query, string $giftStatus): Builder
    {
        if ($giftStatus === self::GIFT_STATUS_FAILED) {
            return $query->where(function (Builder $failed) {
                $failed->whereNotIn('status', self::GIFT_STATUS_SOURCES)->orWhereNull('status');
            });
        }

        return $query->where('status', self::GIFT_STATUS_SOURCES[$giftStatus]);
    }

    // Phone numbers are stored without spaces while people type them grouped ("0903 412 887").
    public function scopeSearch(Builder $query, ?string $term): Builder
    {
        $term = trim((string) $term);

        if ($term === '') {
            return $query;
        }

        $phone = preg_replace('/\s+/', '', $term);

        return $query->where(function (Builder $search) use ($term, $phone) {
            $search->where('respondent_id', 'like', "%$term%")
                ->orWhere('phone_number', 'like', "%$phone%")
                ->orWhere('respondent_phone_number', 'like', "%$phone%");
        });
    }

    /**
     * Respondents per Gifts status for the given (already filtered) query, for the status tabs.
     *
     * @return array<string, int>
     */
    public static function giftStatusCounts(Builder $query): array
    {
        $counts = array_fill_keys(self::GIFT_STATUSES, 0);

        $rows = (clone $query)->toBase()
            ->reorder()
            ->select('status')
            ->selectRaw('COUNT(*) as total')
            ->groupBy('status')
            ->get();

        foreach ($rows as $row) {
            $counts[self::giftStatus($row->status)] += (int) $row->total;
        }

        return $counts;
    }

    public function creator()
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function editor()
    {
        return $this->belongsTo(User::class, 'edited_by');
    }

    /**
     * Put on the list on the Gifts page (by hand or from a file) and not sent yet. What a survey respondent gets
     * follows from the interview, so those are never edited.
     */
    public function isEditableGift(): bool
    {
        return $this->status === self::STATUS_RESPONDENT_PENDING && $this->token?->batch_id !== null;
    }

    /**
     * Whether someone edited or removed this gift after it was loaded here. Ask once the gift lock is held:
     * the phone number and the amount are read before that.
     */
    public function giftChangedSinceLoaded(): bool
    {
        $fields = ['phone_number', 'email', 'channel', 'delivery_method', 'gift_amount', 'price_level'];

        return $this->fresh()?->only($fields) != $this->only($fields);
    }

    public function token()
    {
        return $this->hasOne(ProjectRespondentToken::class);
    }

    public function project()
    {
        return $this->belongsTo(Project::class, 'project_id');
    }

    public function employee()
    {
        return $this->belongsTo(Employee::class);
    }

    public function province()
    {
        return $this->belongsTo(Province::class);
    }

    public function gotitVoucherTransactions()
    {
        return $this->hasMany(ProjectGotItVoucherTransaction::class, 'project_respondent_id');
    }

    public function createGotitVoucherTransactions(array $data)
    {
        return $this->gotitVoucherTransactions()->create($data);
    }

    public function vinnetTransactions()
    {
        return $this->hasMany(ProjectVinnetTransaction::class, 'project_respondent_id');
    }

    public function createVinnetTransactions(array $data)
    {
        return $this->vinnetTransactions()->create($data);
    }

    /**
     * The gift in VND: the amount it was imported with, otherwise the project's price for the province and level.
     */
    public function giftAmount(): int
    {
        return $this->gift_amount !== null
            ? (int) $this->gift_amount
            : $this->project->getPriceForProvince($this->province_id, $this->price_level);
    }

    public function vouchersWithLink()
    {
        return $this->gotitVoucherTransactions()
            ->where('voucher_status', ProjectGotItVoucherTransaction::STATUS_VOUCHER_SUCCESS)
            ->where(fn ($voucher) => $voucher->whereNotNull('voucher_link')->orWhereNotNull('voucher_link_group'));
    }

    /**
     * Staff can show the voucher as a QR code when it is meant to be handed over that way, or when it was bought
     * but never reached the respondent.
     */
    public function canShowVoucherQr(): bool
    {
        return config('voucher_qr.enabled')
            && ($this->delivery_method === self::DELIVERY_QR || $this->status !== self::STATUS_RESPONDENT_GIFT_RECEIVED)
            && ($this->vouchers_with_link_exists ?? $this->vouchersWithLink()->exists());
    }

    public static function findByInterviewURL(Project $project, $interviewURL): self
    {
        $projectRespondent = $project->projectRespondents()
                                    ->where('respondent_id', $interviewURL->shell_chainid . '-' . $interviewURL->respondent_id)
                                    ->orWhere('shell_chainid', $interviewURL->shell_chainid)
                                    ->first();

        return $projectRespondent;
    }
    
    public static function findProjectRespondent(Project $project, $interviewURL, $phoneNumber){

        $projectRespondent = $project->projectRespondents()
                                ->where('respondent_id', $interviewURL->shell_chainid . '-' . $interviewURL->respondent_id)
                                ->where('shell_chainid', $interviewURL->shell_chainid)
                                ->where(function($query) use($interviewURL, $phoneNumber){
                                    $query->where('respondent_phone_number', $interviewURL->respondent_phone_number)
                                            ->orWhere('respondent_phone_number', $phoneNumber)
                                            ->orWhere('phone_number', $interviewURL->respondent_phone_number)
                                            ->orWhere('phone_number', $phoneNumber) ;
                                })
                                ->first();

        return $projectRespondent;
    }

    public static function checkIfRespondentProcessed(Project $project, $interviewURL)
    {
        $exists = $project->projectRespondents()
                        ->where('respondent_id', $interviewURL->shell_chainid . '-' . $interviewURL->respondent_id)
                        ->where('environment', 'live')
                        ->where(function($query) {
                            $query->where('status', ProjectRespondent::STATUS_RESPONDENT_GIFT_RECEIVED)
                                ->orWhere('status', ProjectRespondent::STATUS_RESPONDENT_GIFT_NOT_RECEIVED)
                                ->orWhere('status', ProjectRespondent::STATUS_RESPONDENT_GIFT_PARTIAL)
                                ->orWhere('status', ProjectRespondent::STATUS_RESPONDENT_REJECTED)
                                ->orWhere('status', ProjectRespondent::STATUS_API_FAILED);
                        })
                        ->exists();
            
        if($exists)
        {
            Log::error(self::ERROR_DUPLICATE_RESPONDENTID . ' [Respondent ID: ' . $interviewURL->respondent_id . ']');
            throw new \Exception(self::ERROR_DUPLICATE_RESPONDENTID);
        }

        //Kiểm tra shell_chainid của đáp viên đã được thực hiện giao dịch trước đó hay chưa?
        $exists = $project->projectRespondents()
                        ->where('shell_chainid', $interviewURL->shell_chainid)
                        ->where('environment', 'live')
                        ->where(function($query) {
                            $query->where('status', ProjectRespondent::STATUS_RESPONDENT_GIFT_RECEIVED)
                                ->orWhere('status', ProjectRespondent::STATUS_RESPONDENT_GIFT_NOT_RECEIVED)
                                ->orWhere('status', ProjectRespondent::STATUS_RESPONDENT_GIFT_PARTIAL)
                                ->orWhere('status', ProjectRespondent::STATUS_RESPONDENT_REJECTED)
                                ->orWhere('status', ProjectRespondent::STATUS_API_FAILED);
                        })
                        ->exists();
            
        if($exists)
        {
            Log::error(self::ERROR_DUPLICATE_RESPONDENTID . ' [Shellchain ID: ' . $interviewURL->shell_chainid . ']');
            throw new \Exception(self::ERROR_DUPLICATE_RESPONDENTID);
        }
        
        //Kiểm tra số điện thoại của đáp viên đã được thực hiện giao dịch trước đó hay chưa?
        $exists = $project->projectRespondents()
                    ->where('respondent_phone_number', $interviewURL->respondent_phone_number)
                    ->where('environment', 'live')
                    ->where(function($query) {
                            $query->where('status', ProjectRespondent::STATUS_RESPONDENT_GIFT_RECEIVED)
                                ->orWhere('status', ProjectRespondent::STATUS_RESPONDENT_GIFT_NOT_RECEIVED)
                                ->orWhere('status', ProjectRespondent::STATUS_RESPONDENT_GIFT_PARTIAL)
                                ->orWhere('status', ProjectRespondent::STATUS_RESPONDENT_REJECTED)
                                ->orWhere('status', ProjectRespondent::STATUS_API_FAILED);
                        })
                    ->exists();
              
        if($exists)
        {
            Log::error(self::ERROR_DUPLICATE_RESPONDENT_PHONE_NUMBER . ' [Respondent Phone number: ' . $interviewURL->respondent_phone_number . ']');
            throw new \Exception(self::ERROR_DUPLICATE_RESPONDENT_PHONE_NUMBER);
        }
    }

    public static function checkGiftPhoneNumber(Project $project, $phone_number)
    {
        //Kiểm tra số điện thoại đáp viên nhập đã được nhận quà trước đó chưa?
        $exists = $project->projectRespondents()
                        ->where('environment', 'live')
                        ->where(function($query) use ($phone_number) {
                            $query->where('respondent_phone_number', $phone_number)
                                ->orWhere('phone_number', $phone_number);
                        })
                        ->where(function($query) {
                            $query->where('status', ProjectRespondent::STATUS_RESPONDENT_GIFT_RECEIVED)
                                ->orWhere('status', ProjectRespondent::STATUS_RESPONDENT_GIFT_NOT_RECEIVED)
                                ->orWhere('status', ProjectRespondent::STATUS_RESPONDENT_GIFT_PARTIAL)
                                ->orWhere('status', ProjectRespondent::STATUS_RESPONDENT_REJECTED)
                                ->orWhere('status', ProjectRespondent::STATUS_API_FAILED);
                        })
                        ->exists();
        
        if($exists)
        {
            Log::error(self::ERROR_DUPLICATE_RESPONDENT_PHONE_NUMBER . ' [Phone number: ' . $phone_number . ']');
            throw new \Exception(self::ERROR_DUPLICATE_RESPONDENT_PHONE_NUMBER);
        } 
    }
    
    /**
     * The provider that already delivered this respondent's gift ('vinnet' or 'gotit'), or null.
     */
    public function deliveredGiftChannel(): ?string
    {
        if ($this->vinnetTransactions()->where('vinnet_token_status', TransactionStatus::STATUS_VERIFIED)->exists()) {
            return 'vinnet';
        }

        if ($this->gotitVoucherTransactions()->where('voucher_status', ProjectGotItVoucherTransaction::STATUS_VOUCHER_SUCCESS)->exists()) {
            return 'gotit';
        }

        return null;
    }

    public static function giftAlreadyDeliveredMessage(string $channel): string
    {
        return sprintf(self::ERROR_GIFT_ALREADY_DELIVERED, $channel === 'gotit' ? 'GotIt' : 'Vinnet');
    }

    /**
     * One lock for both providers: a Vinnet and a GotIt request for the same respondent must not both buy.
     */
    public function giftLock(): Lock
    {
        return Cache::lock('gift-transaction-' . $this->id, 300);
    }

    public function updateStatus($status): bool
    {
        $oldStatus = $this->status;
        $this->status = $status;
        $saved = $this->save();

        if ($saved) {
            Log::info("Status updated from {$oldStatus} to {$status} for respondent ID {$this->id}");
        }

        return $saved;
    }
    
}
