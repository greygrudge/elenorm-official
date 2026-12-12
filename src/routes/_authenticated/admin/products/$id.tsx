/**
 * Edit one product: name, price, images, variants (size/color/stock), SEO, description.
 *
 * Admin route file. Only staff can reach it (protected by the
 * _authenticated layout at src/routes/_authenticated/route.tsx).
 */
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { ProductForm } from "@/components/product-form";
import { AdminShell } from "@/components/admin-shell";
import { AdminPageHeader } from "@/components/patterns/admin";
import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";
import { adminListProducts } from "@/lib/admin.functions";
import { SeedReviewsPanel } from "@/components/admin/seed-reviews-panel";
import { useCan } from "@/hooks/use-admin-caps";

export const Route = createFileRoute("/_authenticated/admin/products/$id")({
  head: () => ({
    meta: [{ title: "Edit Product — Admin | ELENORM" }, { name: "robots", content: "noindex" }],
  }),
  component: EditProductPage,
  errorComponent: adminErrorComponent("product"),
  notFoundComponent: AdminNotFound,
});

function EditProductPage() {
  const { id } = Route.useParams();
  const list = useServerFn(adminListProducts);
  const [product, setProduct] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const canWriteReviews = useCan("reviews", "write");

  useEffect(() => {
    list()
      .then((items) => {
        const p = items.find((x: any) => x.id === id);
        if (!p) setError("Product not found");
        else setProduct(p);
      })
      .catch((e) => setError(e.message));
  }, [id, list]);

  return (
    <AdminShell>
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <AdminPageHeader eyebrow="Catalog" title="Edit Product" />
      </div>
      <div className="mt-8">
        {error ? (
          <p className="text-sm text-muted-foreground">{error}</p>
        ) : !product ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : (
          <ProductForm
            initial={{
              id: product.id,
              slug: product.slug,
              name: product.name,
              description: product.description ?? "",
              category: product.category ?? "",
              seo_title: (product as any).seo_title ?? "",
              seo_description: (product as any).seo_description ?? "",
              price_bdt: product.price_bdt,
              compare_at_price_bdt: product.compare_at_price_bdt ?? null,
              sale_starts_at: product.sale_starts_at ?? null,
              sale_ends_at: product.sale_ends_at ?? null,
              featured: product.featured,
              active: product.active,
              allows_custom_design: !!(product as any).allows_custom_design,
              returnable: (product as any).returnable !== false,
              ip_review_needed: Boolean(product.ip_review_needed),

              images: (product.product_images ?? [])
                .slice()
                .sort((a: any, b: any) => a.sort_order - b.sort_order)
                .map((i: any) => i.url),
              imagePaths: Object.fromEntries(
                (product.product_images ?? []).map((i: any) => [i.url, i.storage_path ?? null]),
              ),
              variants: (product.product_variants ?? []).map((v: any) => ({
                size: v.size,
                color: v.color ?? "",
                stock: v.stock,
              })),
            }}
          />
        )}
      </div>
      {product && (
        <div className="mt-8">
          <SeedReviewsPanel productId={product.id} disabled={!canWriteReviews} />
        </div>
      )}
    </AdminShell>
  );
}
