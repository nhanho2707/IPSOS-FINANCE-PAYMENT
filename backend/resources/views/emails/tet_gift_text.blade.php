QUÀ TẾT ĐINH MÙI 2027
Năm cũ đủ mẫu. Năm mới đủ đầy.

Thân gửi {!! $recipientName !!},

Phía sau mỗi con số Ipsos gửi đến khách hàng là công sức của rất nhiều người: người thiết kế nghiên cứu, người theo sát field, người kiểm tra chất lượng, người làm sạch dữ liệu, người lo chứng từ, người vận hành hệ thống và người chăm lo văn phòng.

Cảm ơn bạn đã là một trong những người ấy suốt năm qua. Tết này, Ipsos gửi bạn một lời chúc đúng chuyên môn và một phong lì xì.

LỜI CHÚC ĐINH MÙI, CHIA THEO PHÒNG BAN
@foreach ($wishes as $row)
- {!! $row['team'] !!}: {!! $row['wish'] !!}
@endforeach

Xứng đáng nhận lì xì: 100% ở mọi phòng ban, không khác biệt thống kê.

{!! mb_strtoupper($senderName) !!} LÌ XÌ BẠN
{!! $amountText !!}, voucher Got It{!! $expiryText ? ", hạn dùng đến {$expiryText}" : '' !!}.

Mở lì xì tại: {!! $voucherLink !!}
Đây là quà riêng của bạn, vui lòng không chuyển tiếp email này.

Chúc bạn và gia đình đón Tết sum vầy, bước sang năm Đinh Mùi bình an và đủ đầy.

Thân mến,
{!! $senderName !!}
@if ($supportContact)

Cần hỗ trợ về voucher, vui lòng liên hệ {!! $supportContact !!}.
@endif
