@component('mail::message')
# Cảm ơn bạn đã tham gia khảo sát

Ipsos gửi tặng bạn phần quà trị giá **{{ number_format($amount, 0, ',', '.') }} đồng**.

@if($voucherLink)
@component('mail::button', ['url' => $voucherLink, 'color' => 'primary'])
Nhận quà
@endcomponent

@if($expiry)
Hạn sử dụng: **{{ $expiry }}**
@endif
@else
@component('mail::table')
| Mệnh giá | Mã thẻ | Số seri | Hạn dùng |
|:--|:--|:--|:--|
@foreach($cards as $card)
| {{ number_format($card['value'], 0, ',', '.') }}đ | {{ $card['code'] ?? 'N/A' }} | {{ $card['serial'] ?? 'N/A' }} | {{ $card['expiry'] ?? 'N/A' }} |
@endforeach
@endcomponent
@endif

Mã quà chỉ dùng được một lần, bạn vui lòng không chuyển tiếp email này.

Trân trọng,
Ipsos Việt Nam
@endcomponent
