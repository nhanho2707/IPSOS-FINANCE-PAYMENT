@php
    $image = fn (string $name) => $message->embed(resource_path("images/emails/tet-2027/{$name}.png"));
@endphp
<!DOCTYPE html>
<html lang="vi" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="format-detection" content="telephone=no, date=no, address=no, email=no">
<meta name="color-scheme" content="light only">
<meta name="supported-color-schemes" content="light only">
<title>Quà Tết Đinh Mùi 2027</title>
<!--[if mso]>
<xml><o:OfficeDocumentSettings><o:AllowPNG/><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml>
<style>
table { border-collapse: collapse; }
td, p, a, h1 { font-family: 'Segoe UI', Arial, sans-serif !important; }
p, h1 { mso-line-height-rule: exactly; }
</style>
<![endif]-->
<style>
:root { color-scheme: light only; }
body { margin: 0; padding: 0; width: 100% !important; -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }
@media (max-width: 600px) {
    .outer { padding: 0 !important; }
    .pad { padding-left: 20px !important; padding-right: 20px !important; }
    .cell { padding-left: 16px !important; padding-right: 16px !important; }
    .amount { font-size: 44px !important; }
    .icon { padding-left: 16px !important; }
    .wish { padding-right: 16px !important; }
}
</style>
</head>
<body style="margin:0;padding:0;background-color:#FCE9BE;">
<div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;color:#FCE9BE;mso-hide:all;">
Mỗi phòng ban một lời chúc, và một phong lì xì dành riêng cho bạn.{!! str_repeat('&#847;&zwnj;&nbsp;', 60) !!}
</div>

<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#FCE9BE" style="background-color:#FCE9BE;">
<tr>
<td class="outer" align="center" style="padding:24px 12px;">
<!--[if mso]><table role="presentation" width="640" cellpadding="0" cellspacing="0" border="0" align="center"><tr><td><![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#FFF9EC" style="max-width:640px;margin:0 auto;background-color:#FFF9EC;">

    <tr>
        <td bgcolor="#F6B52B" style="background-color:#F6B52B;font:bold 28px/36px 'Segoe UI',Roboto,Arial,sans-serif;color:#22327A;">
            <img src="{{ $image('hero') }}" width="640" alt="Ipsos. Quà Tết Đinh Mùi 2027. Năm cũ đủ mẫu. Năm mới đủ đầy." style="display:block;width:100%;max-width:640px;height:auto;border:0;">
        </td>
    </tr>
    <tr>
        <td class="pad" style="padding:12px 36px 0;font:14px/21px 'Segoe UI',Roboto,Arial,sans-serif;color:#5B6484;">
            Biểu đồ: Mức độ mong Tết tại Ipsos. Nguồn: hỏi ai cũng gật đầu.
        </td>
    </tr>

    <tr>
        <td class="pad" style="padding:24px 36px 0;font:17px/27px 'Segoe UI',Roboto,Arial,sans-serif;color:#1F2A5C;">
            <p style="margin:0 0 16px;">Thân gửi <strong>{{ $recipientName }}</strong>,</p>
            <p style="margin:0 0 16px;">Phía sau mỗi con số Ipsos gửi đến khách hàng là công sức của rất nhiều người: người thiết kế nghiên cứu, người theo sát field, người kiểm tra chất lượng, người làm sạch dữ liệu, người lo chứng từ, người vận hành hệ thống và người chăm lo văn phòng.</p>
            <p style="margin:0;">Cảm ơn bạn đã là một trong những người ấy suốt năm qua. Tết này, Ipsos gửi bạn một lời chúc đúng chuyên môn và một phong lì xì.</p>
        </td>
    </tr>

    <tr>
        <td class="pad" style="padding:24px 36px 32px;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#FFFFFF" style="border:3px solid #22327A;background-color:#FFFFFF;">
                <tr>
                    <td class="cell" colspan="2" bgcolor="#22327A" style="padding:16px 24px 18px;background-color:#22327A;">
                        <h1 style="margin:0;font:bold 22px/30px 'Segoe UI',Roboto,Arial,sans-serif;color:#F6B52B;">Lời chúc Đinh Mùi, chia theo phòng ban</h1>
                        <p style="margin:2px 0 0;font:15px/22px 'Segoe UI',Roboto,Arial,sans-serif;color:#FFFFFF;">Mời bạn tìm dòng của mình.</p>
                    </td>
                </tr>
                {{-- Name and wish are inline blocks: side by side on desktop, stacked on phones, even in apps that drop the <style> block. --}}
                @foreach ($wishes as $row)
                <tr>
                    <td class="icon" width="40" valign="middle" style="padding:9px 0 9px 24px;border-bottom:1px solid #CDD3E8;"><img src="{{ $image("icon-{$row['icon']}") }}" width="40" height="40" alt="" style="display:block;border:0;"></td>
                    <td class="wish" valign="middle" style="padding:9px 24px 9px 14px;border-bottom:1px solid #CDD3E8;font:16px/24px 'Segoe UI',Roboto,Arial,sans-serif;color:#1F2A5C;">
                        <!--[if mso]><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="142"><![endif]--><div style="display:inline-block;width:142px;vertical-align:middle;font-size:16px;line-height:24px;font-weight:bold;color:#1F2A5C;">{{ $row['team'] }}</div><!--[if mso]></td><td><![endif]--><div style="display:inline-block;max-width:318px;vertical-align:middle;font-size:16px;line-height:24px;color:#1F2A5C;">{{ $row['wish'] }}</div><!--[if mso]></td></tr></table><![endif]-->
                    </td>
                </tr>
                @endforeach
                <tr>
                    <td class="cell" colspan="2" bgcolor="#FFF0C7" style="padding:13px 24px 15px;background-color:#FFF0C7;font:15px/23px 'Segoe UI',Roboto,Arial,sans-serif;color:#1F2A5C;">
                        Xứng đáng nhận lì xì: 100% ở mọi phòng ban, không khác biệt thống kê.
                    </td>
                </tr>
            </table>
        </td>
    </tr>

    <tr>
        <td bgcolor="#C9281E" style="background-color:#C9281E;font-size:0;line-height:0;">
            <img src="{{ $image('envelope-flap') }}" width="640" alt="" style="display:block;width:100%;max-width:640px;height:auto;border:0;">
        </td>
    </tr>
    <tr>
        <td align="center" bgcolor="#C9281E" style="padding:6px 12px 30px;background-color:#C9281E;font:17px/26px 'Segoe UI',Roboto,Arial,sans-serif;color:#FFF5DC;">
            <p style="margin:0;font-weight:bold;font-size:20px;line-height:30px;">{{ $senderName }} lì xì bạn</p>
            <p class="amount" style="margin:10px 0 6px;font-weight:bold;font-size:52px;line-height:60px;color:#F6B52B;">{{ $amountText }}</p>
            <p style="margin:0 0 24px;">Voucher Got It{{ $expiryText ? ", hạn dùng đến {$expiryText}" : '' }}</p>
            <!--[if mso]>
            <v:roundrect href="{{ $voucherLink }}" style="height:60px;v-text-anchor:middle;width:240px;" arcsize="14%" strokecolor="#22327A" strokeweight="3px" fillcolor="#FFF5DC">
            <w:anchorlock/>
            <center style="color:#22327A;font-family:'Segoe UI',Arial,sans-serif;font-size:21px;font-weight:bold;">Mở lì xì</center>
            </v:roundrect>
            <![endif]-->
            <!--[if !mso]><!-->
            <a href="{{ $voucherLink }}" target="_blank" style="display:inline-block;padding:15px 56px 16px;background-color:#FFF5DC;border:3px solid #22327A;border-radius:8px;font:bold 21px/26px 'Segoe UI',Roboto,Arial,sans-serif;color:#22327A;text-decoration:none;">Mở lì xì</a>
            <!--<![endif]-->
            <p style="margin:20px 0 0;font-size:15px;line-height:23px;">Bấm nút để mở trang Got It và làm theo hướng dẫn nhận voucher.<br>Đây là quà riêng của bạn, vui lòng không chuyển tiếp email này.</p>
        </td>
    </tr>
    <tr>
        <td bgcolor="#C9281E" style="background-color:#C9281E;font-size:0;line-height:0;">
            <img src="{{ $image('waves') }}" width="640" alt="" style="display:block;width:100%;max-width:640px;height:auto;border:0;">
        </td>
    </tr>

    <tr>
        <td class="pad" style="padding:34px 36px 36px;font:17px/27px 'Segoe UI',Roboto,Arial,sans-serif;color:#1F2A5C;">
            <p style="margin:0 0 16px;">Chúc bạn và gia đình đón Tết sum vầy, bước sang năm Đinh Mùi bình an và đủ đầy.</p>
            <p style="margin:0;">Thân mến,<br><strong>{{ $senderName }}</strong></p>
        </td>
    </tr>

    <tr>
        <td class="pad" bgcolor="#22327A" style="padding:20px 36px 24px;background-color:#22327A;font:14px/22px 'Segoe UI',Roboto,Arial,sans-serif;color:#DCE2F6;">
            <p style="margin:0;">Nút không mở được? Dán liên kết này vào trình duyệt:<br><a href="{{ $voucherLink }}" target="_blank" style="color:#F6B52B;text-decoration:underline;word-break:break-all;">{{ $voucherLink }}</a></p>
            @if ($supportContact)
            <p style="margin:10px 0 0;">Cần hỗ trợ về voucher, vui lòng liên hệ {{ $supportContact }}.</p>
            @endif
        </td>
    </tr>

</table>
<!--[if mso]></td></tr></table><![endif]-->
</td>
</tr>
</table>
</body>
</html>
