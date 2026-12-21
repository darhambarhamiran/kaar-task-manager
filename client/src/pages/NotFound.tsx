import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { AlertCircle, Home } from "lucide-react";
import { useEffect } from "react";
import { useLocation } from "wouter";

// میزبان همین مسیر را با وضعیت HTTP 404 پاسخ می‌دهد، در حالی که برنامه را سرو می‌کند.
const NOT_FOUND_PATH = "/404";

// برای مسیرهای ناشناخته و مواردی که سرور نبودنشان را تأیید کرده رندر می‌شود.
// این بازگردانی برگشت‌ناپذیر است: هرگز در حال بارگیری، روی سایر خطاها یا پیش
// از روشن‌شدن وضعیت ورود رندر نکن.
export default function NotFound() {
  const [, setLocation] = useLocation();

  useEffect(() => {
    const robots = document.createElement("meta");
    robots.name = "robots";
    robots.content = "noindex";
    document.head.appendChild(robots);

    // ناوبری کامل صفحه: تغییر مسیر سمت کلاینت درخواستی نمی‌فرستد، پس وضعیت 404 ندارد.
    if (window.location.pathname.replace(/\/$/, "") !== NOT_FOUND_PATH) {
      window.location.replace(NOT_FOUND_PATH);
    }

    return () => robots.remove();
  }, []);

  const handleGoHome = () => {
    setLocation("/");
  };

  return (
    <div className="min-h-screen w-full flex items-center justify-center bg-gradient-to-br from-slate-50 to-slate-100">
      <Card className="w-full max-w-lg mx-4 shadow-lg border-0 bg-white/80 backdrop-blur-sm">
        <CardContent className="pt-8 pb-8 text-center">
          <div className="flex justify-center mb-6">
            <div className="relative">
              <div className="absolute inset-0 bg-red-100 rounded-full animate-pulse" />
              <AlertCircle className="relative h-16 w-16 text-red-500" />
            </div>
          </div>

          <h1 className="text-4xl font-bold text-slate-900 mb-2">۴۰۴</h1>

          <h2 className="text-xl font-semibold text-slate-700 mb-4">
            صفحه پیدا نشد
          </h2>

          <p className="text-slate-600 mb-8 leading-relaxed">
            صفحه‌ای که دنبالش بودی اینجا نیست.
            <br />
            ممکن است حذف شده یا جابه‌جا شده باشد.
          </p>

          <div className="flex flex-col sm:flex-row gap-3 justify-center">
            <Button
              onClick={handleGoHome}
              className="bg-blue-600 hover:bg-blue-700 text-white px-6 py-2.5 rounded-lg transition-all duration-200 shadow-md hover:shadow-lg"
            >
              <Home className="w-4 h-4 ml-2" />
              بازگشت به دفتر
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
