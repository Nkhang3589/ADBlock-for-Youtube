# ADBlock for YouTube (Manifest V3)

Extension trình duyệt Chromium (Chrome, Edge, Brave, Cốc Cốc) lọc quảng cáo trực tiếp từ dữ liệu API YouTube (`/youtubei/v1/player`, `/youtubei/v1/next`) kết hợp tua dự phòng và phím tắt `Alt + S`.

## Tính năng (v1.1.0)
- Lọc trực tiếp `adPlacements`, `playerAds`, `adSlots` và các thẻ quảng cáo trong phản hồi JSON của YouTube trước khi trình phát nạp video.
- Lớp tua dự phòng an toàn cho cả cụm 2 quảng cáo liên tiếp, tự khôi phục âm lượng và tốc độ phát gốc.
- Phím tắt **`Alt + S`** bật/tắt nhanh ngay trên trang YouTube kèm thông báo trạng thái.
- Popup theo dõi số quảng cáo đã lọc/bỏ qua.

## Cách cài đặt
1. Tải file `.zip` mới nhất tại mục [Releases](https://github.com/Nkhang3589/ADBlock-for-Youtube/releases) và giải nén ra một thư mục cố định.
2. Mở trình duyệt và truy cập `chrome://extensions` (hoặc `edge://extensions`, `brave://extensions`).
3. Bật **Developer mode** (Chế độ dành cho nhà phát triển) ở góc trên bên phải.
4. Nhấn **Load unpacked** (Tải tiện ích đã giải nén) và chọn thư mục vừa giải nén.
5. Tải lại tab YouTube (`F5`) để sử dụng.