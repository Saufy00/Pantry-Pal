import { useMemo, useState } from "react";
import { Layout } from "@/components/layout";
import {
  useGetNeedsRestock,
  useListShoppingItems,
  useCreateShoppingItem,
  useUpdateShoppingItem,
  useDeleteShoppingItem,
  useUpdateItemStatus,
  getListShoppingItemsQueryKey,
  getGetNeedsRestockQueryKey,
  getListItemsQueryKey,
  getGetItemsSummaryQueryKey,
  getListCategoriesQueryKey,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Plus, CheckCircle2, Circle, Trash2, Package, ShoppingBasket } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/error-state";

function ShoppingRow({
  item,
  onToggle,
  onDelete,
}: {
  item: { id: number; name: string; checked: boolean };
  onToggle: (id: number, checked: boolean) => void;
  onDelete: (id: number) => void;
}) {
  return (
    <li className="flex items-center gap-3 p-3 bg-card border border-card-border rounded-xl shadow-sm">
      <button
        onClick={() => onToggle(item.id, item.checked)}
        aria-label={item.checked ? `Uncheck ${item.name}` : `Check off ${item.name}`}
        aria-pressed={item.checked}
        className="text-primary hover:text-primary/80 transition-colors -m-3 p-3 rounded-full"
      >
        {item.checked ? <CheckCircle2 className="w-5 h-5" /> : <Circle className="w-5 h-5 text-muted-foreground" />}
      </button>
      <span className={`flex-1 font-medium ${item.checked ? "line-through text-muted-foreground" : "text-foreground"}`}>
        {item.name}
      </span>
      <button
        onClick={() => onDelete(item.id)}
        aria-label={`Delete ${item.name}`}
        className="text-muted-foreground hover:text-destructive transition-colors -m-3 p-3 rounded-full"
      >
        <Trash2 className="w-4 h-4" />
      </button>
    </li>
  );
}

export default function Shopping() {
  const queryClient = useQueryClient();
  const [newItemName, setNewItemName] = useState("");

  const needsRestock = useGetNeedsRestock();
  const customItems = useListShoppingItems();
  
  const createItem = useCreateShoppingItem();
  const updateItem = useUpdateShoppingItem();
  const deleteItem = useDeleteShoppingItem();
  const updateStatus = useUpdateItemStatus();

  const handleAddCustom = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newItemName.trim()) return;

    createItem.mutate(
      { data: { name: newItemName.trim() } },
      {
        onSuccess: () => {
          setNewItemName("");
          queryClient.invalidateQueries({ queryKey: getListShoppingItemsQueryKey() });
        },
        onError: () => toast.error("Failed to add item"),
      }
    );
  };

  type ShoppingRow = { id: number; name: string; checked: boolean };
  const listKey = getListShoppingItemsQueryKey();
  const patchList = (fn: (rows: ShoppingRow[]) => ShoppingRow[]) =>
    queryClient.setQueryData(listKey, (old: unknown) =>
      Array.isArray(old) ? fn(old as ShoppingRow[]) : old,
    );
  const refresh = () => queryClient.invalidateQueries({ queryKey: listKey });

  const handleToggleCustom = (id: number, checked: boolean) => {
    patchList((rows) => rows.map((r) => (r.id === id ? { ...r, checked: !checked } : r)));
    updateItem.mutate(
      { id, data: { checked: !checked } },
      {
        onSettled: refresh,
        onError: () => toast.error("Couldn't update that item. Reverted."),
      }
    );
  };

  const handleDeleteCustom = (id: number) => {
    patchList((rows) => rows.filter((r) => r.id !== id));
    deleteItem.mutate(
      { id },
      {
        onSettled: refresh,
        onError: () => toast.error("Couldn't delete that item. Reverted."),
      }
    );
  };

  const handleClearChecked = async () => {
    const ids = (customItems.data ?? []).filter((i) => i.checked).map((i) => i.id);
    if (ids.length === 0) return;
    patchList((rows) => rows.filter((r) => !r.checked));
    const results = await Promise.allSettled(ids.map((id) => deleteItem.mutateAsync({ id })));
    const failed = results.filter((r) => r.status === "rejected").length;
    if (failed > 0) toast.error(`Couldn't clear ${failed} item${failed > 1 ? "s" : ""}. Restored.`);
    else toast.success(`Cleared ${ids.length} item${ids.length > 1 ? "s" : ""}`);
    refresh();
  };

  const { toBuy, inBasket } = useMemo(() => {
    const rows = customItems.data ?? [];
    return { toBuy: rows.filter((r) => !r.checked), inBasket: rows.filter((r) => r.checked) };
  }, [customItems.data]);

  const handleMarkRestocked = (id: number, name: string) => {
    updateStatus.mutate(
      { id, data: { status: "in_stock" } },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getGetNeedsRestockQueryKey() });
          queryClient.invalidateQueries({ queryKey: getListItemsQueryKey() });
          queryClient.invalidateQueries({ queryKey: getGetItemsSummaryQueryKey() });
          queryClient.invalidateQueries({ queryKey: getListCategoriesQueryKey() });
          toast.success(`${name} restocked!`);
        },
        onError: () => toast.error("Failed to restock item"),
      }
    );
  };

  const isLoading = needsRestock.isLoading || customItems.isLoading;

  return (
    <Layout>
      <section className="mb-6">
        <h1 className="text-2xl md:text-3xl font-serif font-semibold text-foreground tracking-tight">
          Shopping List
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          Items running low and custom items you need to buy.
        </p>
      </section>

      {(needsRestock.isError && !needsRestock.data) || (customItems.isError && !customItems.data) ? (
        <ErrorState
          error={needsRestock.error ?? customItems.error}
          onRetry={() => {
            needsRestock.refetch();
            customItems.refetch();
          }}
          isRetrying={needsRestock.isFetching || customItems.isFetching}
        />
      ) : (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 items-start">
        {/* Needs Restock Section */}
        <section className="space-y-4">
          <h2 className="text-lg font-serif font-medium flex items-center gap-2 border-b pb-2">
            <Package className="w-5 h-5 text-primary" />
            Inventory to Restock
          </h2>
          {needsRestock.isLoading ? (
            <div className="space-y-2">
              <Skeleton className="h-14 w-full rounded-xl" />
              <Skeleton className="h-14 w-full rounded-xl" />
            </div>
          ) : needsRestock.data && needsRestock.data.length > 0 ? (
            <div className="space-y-2">
              {needsRestock.data.map((item) => (
                <div key={item.id} className="flex items-center justify-between p-3 bg-card border border-card-border rounded-xl shadow-sm">
                  <div className="flex flex-col">
                    <span className="font-medium text-foreground">{item.name}</span>
                    <span className="text-xs text-muted-foreground">
                      {[item.quantity && `${item.quantity}${item.unit ? " " + item.unit : ""}`, item.location].filter(Boolean).join(" • ")}
                    </span>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-9 pointer-coarse:h-11 rounded-full text-xs shrink-0 ml-3"
                    onClick={() => handleMarkRestocked(item.id, item.name)}
                    disabled={updateStatus.isPending}
                  >
                    Mark Restocked
                  </Button>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground italic py-4">All inventory items are fully stocked.</p>
          )}
        </section>

        {/* Custom Shopping List Section */}
        <section className="space-y-4">
          <h2 className="text-lg font-serif font-medium flex items-center gap-2 border-b pb-2">
            <CheckCircle2 className="w-5 h-5 text-primary" />
            Extra Items
          </h2>
          
          <form onSubmit={handleAddCustom} className="flex gap-2">
            <Input
              placeholder="Add milk, eggs, etc..."
              value={newItemName}
              onChange={(e) => setNewItemName(e.target.value)}
              className="flex-1"
              disabled={createItem.isPending}
            />
            <Button type="submit" disabled={!newItemName.trim() || createItem.isPending} className="px-4">
              <Plus className="w-4 h-4" />
            </Button>
          </form>

          {customItems.isLoading ? (
            <div className="space-y-2">
              <Skeleton className="h-12 w-full rounded-xl" />
              <Skeleton className="h-12 w-full rounded-xl" />
            </div>
          ) : customItems.data && customItems.data.length > 0 ? (
            <div className="space-y-6">
              {toBuy.length > 0 ? (
                <ul className="space-y-2">
                  {toBuy.map((item) => (
                    <ShoppingRow key={item.id} item={item} onToggle={handleToggleCustom} onDelete={handleDeleteCustom} />
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground py-2 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-success" aria-hidden="true" />
                  Everything on your list is in the basket.
                </p>
              )}

              {inBasket.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-medium text-muted-foreground flex items-center gap-2">
                      <ShoppingBasket className="w-4 h-4" aria-hidden="true" />
                      In the basket ({inBasket.length})
                    </h3>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="rounded-full text-muted-foreground hover:text-foreground"
                      onClick={handleClearChecked}
                    >
                      {inBasket.length > 1 ? "Clear all" : "Clear"}
                    </Button>
                  </div>
                  <ul className="space-y-2">
                    {inBasket.map((item) => (
                      <ShoppingRow key={item.id} item={item} onToggle={handleToggleCustom} onDelete={handleDeleteCustom} />
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground italic py-4">Your custom shopping list is empty.</p>
          )}
        </section>
      </div>
      )}
    </Layout>
  );
}
