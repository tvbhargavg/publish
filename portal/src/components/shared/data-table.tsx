"use client";

import * as React from "react";
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
} from "@tanstack/react-table";
import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { SelectField } from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { PaginationMeta } from "@/types";

interface DataTableProps<TData> {
  data: TData[];
  columns: ColumnDef<TData, unknown>[];
  meta?: PaginationMeta;
  loading?: boolean;
  search?: string;
  searchPlaceholder?: string;
  onSearchChange?: (value: string) => void;
  filters?: React.ReactNode;
  actions?: React.ReactNode;
  hasActiveFilters?: boolean;
  onResetFilters?: () => void;
  onPageChange?: (page: number) => void;
  onPerPageChange?: (perPage: number) => void;
  emptyTitle: string;
  emptyText: string;
}

export function DataTable<TData>({
  data,
  columns,
  meta,
  loading = false,
  search = "",
  searchPlaceholder,
  onSearchChange,
  filters,
  actions,
  hasActiveFilters = false,
  onResetFilters,
  onPageChange,
  onPerPageChange,
  emptyTitle,
  emptyText,
}: DataTableProps<TData>): React.ReactElement {
  const t = useTranslations("common");

  const table = useReactTable({
    data,
    columns,
    getCoreRowModel: getCoreRowModel(),
  });

  const showToolbar =
    Boolean(onSearchChange) || Boolean(filters) || Boolean(actions);

  return (
    <Card className="overflow-hidden">
      {showToolbar ? (
        <div className="flex flex-wrap items-center gap-2.5 border-b border-dashed px-4 py-3">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
            {onSearchChange ? (
              <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  type="search"
                  value={search}
                  onChange={(e) => onSearchChange(e.target.value)}
                  placeholder={searchPlaceholder ?? t("search")}
                  aria-label={searchPlaceholder ?? t("search")}
                  className="pl-9"
                />
              </div>
            ) : null}
            {filters}
            {hasActiveFilters && onResetFilters ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={onResetFilters}
              >
                {t("reset")}
              </Button>
            ) : null}
          </div>
          {actions ? (
            <div className="flex w-full items-center justify-end gap-2 sm:ml-auto sm:w-auto">
              {actions}
            </div>
          ) : null}
        </div>
      ) : null}

      <Table>
        <TableHeader>
          {table.getHeaderGroups().map((hg) => (
            <TableRow key={hg.id}>
              {hg.headers.map((header) => (
                <TableHead key={header.id}>
                  {header.isPlaceholder
                    ? null
                    : flexRender(
                        header.column.columnDef.header,
                        header.getContext(),
                      )}
                </TableHead>
              ))}
            </TableRow>
          ))}
        </TableHeader>
        <TableBody>
          {loading && data.length === 0 ? (
            <TableRow>
              <TableCell
                colSpan={columns.length}
                className="py-10 text-center text-muted-foreground"
              >
                {t("loading")}
              </TableCell>
            </TableRow>
          ) : table.getRowModel().rows.length === 0 ? (
            <TableRow>
              <TableCell
                colSpan={columns.length}
                className="py-10 text-center whitespace-normal"
              >
                <div className="font-semibold text-foreground">
                  {hasActiveFilters ? t("noResultsTitle") : emptyTitle}
                </div>
                <div className="mt-1 text-sm text-muted-foreground">
                  {hasActiveFilters ? t("noResultsHint") : emptyText}
                </div>
              </TableCell>
            </TableRow>
          ) : (
            table.getRowModel().rows.map((row) => (
              <TableRow key={row.id}>
                {row.getVisibleCells().map((cell) => (
                  <TableCell key={cell.id}>
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </TableCell>
                ))}
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>

      {meta ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-2.5 text-xs text-muted-foreground">
          <div>
            {t("showingEntries", {
              from: meta.from,
              to: meta.to,
              total: meta.total,
            })}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {onPerPageChange ? (
              <div className="flex items-center gap-1.5">
                <span>{t("rowsPerPage")}</span>
                <SelectField
                  ariaLabel={t("rowsPerPage")}
                  value={String(meta.per_page)}
                  onValueChange={(val) => onPerPageChange(Number(val))}
                  className="h-7 px-2 text-xs"
                  options={[
                    { value: "10", label: "10" },
                    { value: "25", label: "25" },
                    { value: "50", label: "50" },
                  ]}
                />
              </div>
            ) : null}
            {onPageChange ? (
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="icon-sm"
                  onClick={() => onPageChange(meta.current_page - 1)}
                  disabled={meta.current_page <= 1}
                  aria-label={t("previous")}
                >
                  <ChevronLeft className="size-4" />
                </Button>
                <span className="min-w-[3.5rem] text-center font-medium text-foreground">
                  {meta.current_page} / {meta.last_page}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="icon-sm"
                  onClick={() => onPageChange(meta.current_page + 1)}
                  disabled={meta.current_page >= meta.last_page}
                  aria-label={t("next")}
                >
                  <ChevronRight className="size-4" />
                </Button>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </Card>
  );
}
