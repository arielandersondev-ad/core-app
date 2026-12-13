import Image from "next/image";
import Link from "next/link";
import { LoginForm } from "@/features/auth/components/login-form";
import { loginNotice } from "@/features/auth/utils/login-notice";
import { PRODUCT_NAME } from "@/shared/brand/brand";
import { BrandMark } from "@/shared/components/layout/brand-mark";

export default async function LoginPage({ searchParams }: {
  searchParams: Promise<{ returnTo?: string; reason?: string }>;
}) {
  const { returnTo, reason } = await searchParams;
  return (
    <main className="min-h-0 flex-1 overflow-y-auto bg-background px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-8">
      <div className="mx-auto grid min-h-full max-w-5xl content-center gap-6 py-4 md:grid-cols-2 md:items-center md:gap-12 lg:gap-20">
        <div className="grid min-h-28 place-items-center rounded-3xl border border-border bg-[radial-gradient(ellipse_at_center,var(--primary-subtle),var(--surface)_72%)] md:min-h-[30rem]">
          <Image
            src="/brand/crowant-animals.svg"
            alt=""
            width={530}
            height={420}
            loading="eager"
            unoptimized
            className="h-auto w-28 md:w-3/4 md:max-w-88 dark:brightness-150"
          />
        </div>
        <section aria-labelledby="dentistry-login-title" className="mx-auto w-full max-w-sm min-w-0 py-2 sm:px-4">
          <div className="mb-6 flex items-center gap-2.5 text-sm font-semibold text-foreground">
            <BrandMark />
            <span>{PRODUCT_NAME}</span>
          </div>
          <h1 id="dentistry-login-title" className="mb-5 font-display text-3xl font-semibold tracking-tight text-foreground">
            Iniciar sesión
          </h1>
          <LoginForm returnTo={returnTo} notice={loginNotice(reason)} />
          <Link href="/landing" className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-md text-sm text-muted underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring">
            <span aria-hidden="true">←</span> Volver a la página principal
          </Link>
        </section>
      </div>
    </main>
  );
}
