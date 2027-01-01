# Damla

*[English](README.md)*

Damla, Ubuntu masaüstüne sıvı cam damlalar ekleyen bir GNOME Shell eklentisi. Pencere önizlemeleri, denetimler ve ekran görüntüleri dock'tan, üst bardan ve ekranın kenarından cam gibi akarak çıkar. Yan yana getirilen pencereler camla birleşir. Ubuntu'nun kendi düzeni değişmez.

![Pencereleri camla birleştirme ve düzen değiştirme](docs/duzenler.gif)

## Neler yapar

| | |
|---|---|
| ![Dock'un üstünde pencere önizlemeleri](docs/dock.png) | **Dock.** Bir uygulamanın üstüne gelince pencereleri görünür, küçültülmüş olanlar da. Dosyayı bir önizlemenin üstüne sürükleyin, o pencere imlecinizin altına gelsin. Sürüklerken bir klasörün üstünde bekleyerek içine, oradan da alt klasörlere girebilirsiniz. |
| ![Cam damlada hızlı ayarlar](docs/durum.png) | **Durum.** Ses, parlaklık, Wi-Fi, Bluetooth, güç modu ve pil. Wi-Fi, Bluetooth ve güç listeleri aynı damlanın içinde açılır. |
| ![Saat ve müzik](docs/saat.png) | **Saat.** Saat, tarih ve çalan müziğin düğmeleri. |
| ![Ekran görüntüsü rafı](docs/raf.png) | **Ekran görüntüsü rafı.** Son görüntüler ekranın sol kenarında durur. İstediğiniz uygulamaya sürükleyin, kopyalayın, silin ya da içindeki yazıyla arayın. |
| ![Ayarlar](docs/ayarlar.png) | **Ayarlar.** Durum damlasının en altındaki *Damla ayarları* düğmesiyle açılır. Değişiklikler anında geçerli olur. |

**Birleşik pencereler.** Bir pencereyi ötekinin yanına sürükleyip kısa süre bekleyin, camla birleşirler. Birleşik pencereler birlikte taşınır, küçülür ve öne gelir. Aradaki camı sürükleyince ikisi birden boyutlanır. Camın üstüne gelince düzenler ve pencereleri ayıran makas çıkar.

**Pencere grupları.** Camdaki yer imi düğmesi birleşik pencereleri bir adla kaydeder. Gruplar durum damlasında durur; tıklayınca kapalı uygulamalar açılır, hepsi eski yerine geçip yeniden birleşir. Dosyalar aynı klasörle açılır, öteki uygulamalarda hangi belgenin açılacağına uygulamanın kendisi karar verir.

**Başlığın her yerinden taşıma.** Bazı uygulamalar başlığı düğmeler ve arama kutusuyla doldurur, tutacak yer kalmaz. Damla açıkken başlığın her yerinden basıp çekebilirsiniz, düz tıklama yine düğmeye gider. Yazı alanları ve tarayıcı sekmeleri kendi sürüklemesini korur. X11'de çalışır, ayarlardan kapatılabilir.

## Gerekenler

- Ubuntu 24.04 (GNOME 46)
- **X11** oturumu: giriş ekranındaki dişliden *Ubuntu on Xorg* seçilir. Wayland'da sınanmadı; raftan dosya sürükleme ve klasörlerin içine bırakma orada çalışmaz.
- Pencere önizlemeleri için dock **altta** olmalı: *Ayarlar → Ubuntu Masaüstü → Dock → Ekrandaki konumu*. Ubuntu'nun varsayılanı soldadır ve önizlemeler orada açılmaz.
- İsteğe bağlı, görüntülerdeki yazıda arama için: `sudo apt install tesseract-ocr`

## Kurulum

```bash
git clone https://github.com/fserdeniz/damla.git
cd damla
./damla-kur.sh
```

Sonra `Alt+F2`, `r`, `Enter`. `sudo` gerekmez, her şey ev klasörünüze kurulur. Tesseract kuruluysa betik Türkçe tanıma verisini de Ubuntu'nun paket arşivinden indirir.

Kaldırmak için: `./damla-kur.sh --kaldir`

## Bilinmesi iyi olanlar

- Görüntülerdeki yazı bilgisayarınızda okunur, hiçbir yere gönderilmez. Yalnızca sizin okuyabildiğiniz `~/.cache/damla/metin.json` dosyasında durur, seçeneği kapatınca silinir.
- Damla tek bir bilgisayarda kullanıldı ve sanal ekranda sınandı. Çok monitörlü kullanımın daha çok denenmesi gerekiyor.
- Arayüz Türkçe ve İngilizce. Sistem dilinize uyar; *Damla ayarları → Genel → Dil* satırından değiştirebilirsiniz. Yeni bir dil eklemek için [`lang/en.js`](damla@liquidubuntu/lang/en.js) dosyasını kopyalayıp çevirin ve [`i18n.js`](damla@liquidubuntu/i18n.js) içindeki listeye ekleyin.
- GNOME Shell'in ve Ubuntu Dock'un iç parçalarını kullandığı için başka GNOME sürümlerinde bozulabilir.

## Sınamalar

[`test/`](test/) klasöründeki betikler görünmez bir ekranda ayrı bir GNOME oturumu açar ve sanal fareyle kullanır. `xvfb` ve `ffmpeg` gerekir. `DAMLA_SADE=1` temiz bir Ubuntu kurar, verilmezse kendi masaüstü ayarlarınız kopyalanır.

```bash
DAMLA_SADE=1 test/ayar.sh      # ayarlar
DAMLA_SADE=1 test/birlik.sh    # birleşik pencereler ve düzenler
DAMLA_SADE=1 test/grup.sh      # pencere gruplarını kaydetme ve açma
DAMLA_SADE=1 test/baslik.sh    # başlıktan taşıma
DAMLA_SADE=1 test/dil.sh       # İngilizce arayüz ve dil değiştirme
```

Sınama oturumu gerçek sistem veri yoluna bağlıdır. Gerçek Wi-Fi, Bluetooth ya da güç düğmelerine tıklayan sınama yazmayın.

## Teşekkür

Fikir, macOS için yapılmış [MorphGlass](https://morphglass.app/) uygulamasından geldi. Damla bağımsız bir projedir, onunla ortak kodu ya da bağı yoktur.

Görüntülerde gerçek uygulamalar, uydurma içerikle görünür. Duvar kâğıdı (mizuno, *Northan lights*) ve fotoğraflar (orbitelambda, Tibor Mokanszki, amaral) Ubuntu 24.04'ün duvar kâğıtlarındandır; lisansları [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).

## Lisans

[GPL-2.0-or-later](LICENSE)
