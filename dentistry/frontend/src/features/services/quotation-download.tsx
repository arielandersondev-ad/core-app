"use client";

import { Icon } from "@app/ui/icons";
import { useMutation } from "@tanstack/react-query";
import { Button } from "@/shared/components/ui";
import { quoteNumber } from "./quotations";

export function QuotationDownload({ id, number }: { id: string; number: number }) {
  const download = useMutation({
    mutationFn: async () => {
      const response = await fetch("/api/dentistry/quotations/" + encodeURIComponent(id) + "/pdf", {
        cache: "no-store",
      });
      if (!response.ok || response.headers.get("content-type") !== "application/pdf")
        throw new Error("No se pudo descargar el PDF.");
      const link = document.createElement("a");
      link.href = URL.createObjectURL(await response.blob());
      link.download = quoteNumber(number) + ".pdf";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    },
  });
  return (
    <div>
      <Button
        leftIcon={<Icon name="download" />}
        variant="outline"
        disabled={download.isPending}
        loading={download.isPending}
        onClick={() => download.mutate()}
      >
        Descargar PDF
      </Button>
      {download.isError && (
        <p role="alert" className="text-sm text-danger">
          No se pudo descargar el PDF. Inténtalo de nuevo.
        </p>
      )}
    </div>
  );
}
