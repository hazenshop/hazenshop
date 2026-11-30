"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import Image from "next/image";
import {
  ShoppingBag,
  Search,
  Truck,
  Phone,
  Printer,
  Download,
  Clock,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  Edit2,
  X,
  Loader2,
  ShieldAlert,
  MessageCircle,
  HelpCircle,
  CheckSquare,
  Square,
  Trash2,
  Eye,
  Package,
} from "lucide-react";
import { Order, OrderItem, OrderStatus, Product, SiteSettings } from "@/lib/types";
import { formatPrice, getStatusColor, generateOrdersCSV, getCourierTrackingUrl } from "@/lib/utils";
import OrderInvoiceModal from "@/components/admin/OrderInvoiceModal";
import OrderProductsModal from "@/components/admin/OrderProductsModal";
import OrderEditModal from "@/components/admin/OrderEditModal";
import FraudCheckModal from "@/components/admin/FraudCheckModal";
import HelpGuideModal from "@/components/admin/HelpGuideModal";
import { useToast } from "@/context/ToastContext";

export default function AdminOrdersPage() {
  const { showToast } = useToast();
  const [orders, setOrders] = useState<Order[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [settings, setSettings] = useState<SiteSettings | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [loading, setLoading] = useState(true);

  // Modals & bulk state
  const [selectedInvoiceOrder, setSelectedInvoiceOrder] = useState<Order | null>(null);
  const [selectedProductsOrder, setSelectedProductsOrder] = useState<Order | null>(null);
  const [editingOrder, setEditingOrder] = useState<Order | null>(null);
  const [selectedFraudCheckOrder, setSelectedFraudCheckOrder] = useState<Order | null>(null);
  const [editingCourierOrder, setEditingCourierOrder] = useState<Order | null>(null);
  const [courierName, setCourierName] = useState("");
  const [trackingCode, setTrackingCode] = useState("");
  const [sendingCourier, setSendingCourier] = useState<string | null>(null);
  const [courierFeedback, setCourierFeedback] = useState<{
    type: "success" | "error";
    message: string;
    trackingCode?: string;
    consignmentId?: string;
  } | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isHelpOpen, setIsHelpOpen] = useState(false);
  const [bulkLoading, setBulkLoading] = useState(false);

  const fetchData = async () => {
    try {
      const [orderRes, setRes, prodRes] = await Promise.all([
        fetch("/api/orders").then((r) => r.json()),
        fetch("/api/settings").then((r) => r.json()),
        fetch("/api/products").then((r) => r.json()).catch(() => ({ products: [] })),
      ]);
      if (orderRes.orders) setOrders(orderRes.orders);
      if (setRes.settings) setSettings(setRes.settings);
      if (prodRes?.products) setProducts(prodRes.products);
    } catch (e) {
      console.error(e);
      showToast("অর্ডার তালিকা লোড করতে সমস্যা হয়েছে। দয়া করে পেজটি রিফ্রেশ করুন। (Failed to load orders)", "error");
    } finally {
      setLoading(false);
    }
  };

  const getProductInfo = (item: OrderItem) => {
    const matched = products.find(
      (p) => p.id === item.productId || (item.productSlug && p.slug === item.productSlug)
    );
    const slug = item.productSlug || matched?.slug || "";
    const image = item.productImage || matched?.images?.[0] || "";
    const currentStock = matched?.stock;
    const isUnlimited = matched?.isUnlimitedStock;
    return { matched, slug, image, currentStock, isUnlimited };
  };

  useEffect(() => {
    fetchData();
  }, []);

  const handleStatusChange = async (orderId: string, newStatus: OrderStatus) => {
    try {
      const res = await fetch(`/api/orders/${orderId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: newStatus }),
      });

      if (res.ok) {
        showToast(`Order #${orderId} marked as ${newStatus}`);
        setOrders((prev) =>
          prev.map((o) => (o.id === orderId ? { ...o, status: newStatus } : o))
        );
      }
    } catch (e) {
      showToast("Failed to update status", "error");
    }
  };

  const handleSendToCourier = async (courier: "steadfast" | "pathao") => {
    if (!editingCourierOrder) return;
    setSendingCourier(courier);
    setCourierFeedback(null);
    try {
      const res = await fetch("/api/courier/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId: editingCourierOrder.id,
          courier,
        }),
      });

      const data = await res.json();
      if (data.success && data.order) {
        const successMsg = data.message || `Sent to ${data.order.courierName}! Tracking: ${data.trackingCode}`;
        setCourierFeedback({
          type: "success",
          message: successMsg,
          trackingCode: data.trackingCode,
          consignmentId: data.consignmentId,
        });
        showToast(successMsg, "success");
        setOrders((prev) =>
          prev.map((o) => (o.id === editingCourierOrder.id ? data.order : o))
        );
        setEditingCourierOrder(data.order);
      } else {
        const errorMsg = data.message || `Steadfast API call failed (HTTP ${res.status}). Please check your API key and account status in Settings.`;
        console.error("[Courier Dispatch Error]", { status: res.status, data });
        setCourierFeedback({
          type: "error",
          message: errorMsg,
        });
        showToast(errorMsg, "error");
      }
    } catch (e) {
      const errorMsg = e instanceof Error ? e.message : "Error communicating with courier API";
      console.error("[Courier Dispatch Catch]", e);
      setCourierFeedback({
        type: "error",
        message: `Network or server error: ${errorMsg}`,
      });
      showToast(errorMsg, "error");
    } finally {
      setSendingCourier(null);
    }
  };

  const handleSaveCourier = async () => {
    if (!editingCourierOrder) return;
    try {
      const res = await fetch(`/api/orders/${editingCourierOrder.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: "shipped",
          courierName: courierName.trim(),
          trackingCode: trackingCode.trim(),
        }),
      });

      if (res.ok) {
        showToast(`Assigned ${courierName} to #${editingCourierOrder.id}`);
        setOrders((prev) =>
          prev.map((o) =>
            o.id === editingCourierOrder.id
              ? { ...o, status: "shipped", courierName: courierName.trim(), trackingCode: trackingCode.trim() }
              : o
          )
        );
        setEditingCourierOrder(null);
      }
    } catch (e) {
      showToast("Failed to save courier info", "error");
    }
  };

  const handleBulkStatusChange = async (newStatus: OrderStatus) => {
    if (selectedIds.length === 0) return;
    setBulkLoading(true);
    let count = 0;
    try {
      for (const id of selectedIds) {
        const res = await fetch(`/api/orders/${id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: newStatus }),
        });
        if (res.ok) count++;
      }
      showToast(`${count} টি অর্ডারের স্ট্যাটাস "${newStatus}" করা হয়েছে!`, "success");
      setOrders((prev) =>
        prev.map((o) => (selectedIds.includes(o.id) ? { ...o, status: newStatus } : o))
      );
      setSelectedIds([]);
    } catch {
      showToast("Error updating orders", "error");
    } finally {
      setBulkLoading(false);
    }
  };

  const handleBulkSendCourier = async (courier: "steadfast" | "pathao") => {
    if (selectedIds.length === 0) return;
    setBulkLoading(true);
    let successCount = 0;
    try {
      for (const orderId of selectedIds) {
        const res = await fetch("/api/courier/send", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ orderId, courier }),
        });
        const data = await res.json();
        if (data.success && data.order) {
          successCount++;
          setOrders((prev) => prev.map((o) => (o.id === orderId ? data.order : o)));
        }
      }
      showToast(`সফলভাবে ${successCount} টি পার্সেল ${courier === "steadfast" ? "Steadfast" : "Pathao"}-এ পাঠানো হয়েছে!`, "success");
      setSelectedIds([]);
    } catch {
      showToast("Error sending some parcels", "error");
    } finally {
      setBulkLoading(false);
    }
  };

  const handleDeleteOrder = async (orderId: string) => {
    if (!window.confirm(`Are you sure you want to permanently delete order #${orderId}? This cannot be undone.`)) return;
    try {
      const res = await fetch(`/api/orders/${orderId}`, {
        method: "DELETE",
      });
      if (res.ok) {
        showToast(`Order #${orderId} deleted successfully!`, "success");
        setOrders((prev) => prev.filter((o) => o.id !== orderId));
        setSelectedIds((prev) => prev.filter((id) => id !== orderId));
      } else {
        showToast("Failed to delete order", "error");
      }
    } catch {
      showToast("Network error deleting order", "error");
    }
  };

  const handleBulkDelete = async () => {
    if (selectedIds.length === 0) return;
    if (!window.confirm(`Are you sure you want to permanently delete ${selectedIds.length} selected orders?`)) return;
    setBulkLoading(true);
    let deletedCount = 0;
    try {
      for (const id of selectedIds) {
        const res = await fetch(`/api/orders/${id}`, { method: "DELETE" });
        if (res.ok) deletedCount++;
      }
      showToast(`Successfully deleted ${deletedCount} orders`, "success");
      setOrders((prev) => prev.filter((o) => !selectedIds.includes(o.id)));
      setSelectedIds([]);
    } catch {
      showToast("Error deleting some orders", "error");
    } finally {
      setBulkLoading(false);
    }
  };

  const getWhatsAppConfirmationLink = (order: Order) => {
    const raw = order.customerPhone.replace(/[^0-9]/g, "");
    const phone = raw.startsWith("88") ? raw : `88${raw}`;
    const itemsText = order.items.map((i) => `${i.quantity}x ${i.productName}`).join(", ");
    const msg = `আসসালামু আলাইকুম ${order.customerName}! 🌸\nHAZENSHOP BD থেকে আপনার #${order.id} অর্ডারের জন্য যোগাযোগ করছি।\n\n📦 পণ্যের বিবরণ: ${itemsText}\n💰 মোট বিল (COD): ৳${order.totalAmount}\n📍 ডেলিভারি ঠিকানা: ${order.customerAddress}\n\nআপনার অর্ডারটি কি কনফার্ম করব? ধন্যবাদ!`;
    return `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`;
  };

  const toggleSelectAll = () => {
    if (selectedIds.length === filteredOrders.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filteredOrders.map((o) => o.id));
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]
    );
  };

  const filteredOrders = orders.filter((o) => {
    const matchStatus = statusFilter === "all" || o.status === statusFilter;
    const q = search.toLowerCase();
    const matchSearch =
      !search ||
      o.id.toLowerCase().includes(q) ||
      o.customerPhone.includes(q) ||
      o.customerName.toLowerCase().includes(q) ||
      (o.trackingCode && o.trackingCode.toLowerCase().includes(q));

    return matchStatus && matchSearch;
  });

  const incompleteCount = orders.filter((o) => o.status === "incomplete").length;

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Top Header & Bulk Actions */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 sm:gap-4">
        <div>
          <h1 className="text-xl sm:text-3xl font-black text-white">Order Management</h1>
          <p className="text-xs text-slate-400 mt-0.5">
            View customer details, assign couriers, update delivery status and print invoices
          </p>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto flex-wrap">
          <button
            onClick={() => setIsHelpOpen(true)}
            className="bg-brand-500/20 hover:bg-brand-500/30 text-brand-300 font-bold text-xs px-3.5 py-2 rounded-xl border border-brand-500/40 flex items-center gap-1.5 transition-colors"
          >
            <HelpCircle className="w-4 h-4 text-brand-400" />
            <span>নির্দেশিকা (Guide)</span>
          </button>

          <Link
            href="/admin/fraud-checker"
            className="bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 font-bold text-xs px-3.5 py-2 rounded-xl border border-rose-500/30 transition-colors flex items-center gap-1.5"
            title="Check Customer Fraud History"
          >
            <ShieldAlert className="w-4 h-4" />
            <span>Fraud Check</span>
          </Link>

          <Link
            href="/admin/incomplete-orders"
            className="bg-amber-500/10 hover:bg-amber-500/20 text-amber-400 font-bold text-xs px-3.5 py-2 rounded-xl border border-amber-500/30 transition-colors flex items-center gap-1.5"
          >
            <Clock className="w-4 h-4" />
            <span>Incomplete ({incompleteCount})</span>
          </Link>

          <button
            onClick={() => {
              if (filteredOrders.length === 0) {
                showToast("No orders to export", "error");
                return;
              }
              const csvContent = generateOrdersCSV(filteredOrders);
              const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
              const url = URL.createObjectURL(blob);
              const link = document.createElement("a");
              link.setAttribute("href", url);
              link.setAttribute("download", `hazen-orders-${new Date().toISOString().slice(0, 10)}.csv`);
              document.body.appendChild(link);
              link.click();
              document.body.removeChild(link);
              showToast(`Exported ${filteredOrders.length} orders!`);
            }}
            className="bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs px-3.5 py-2 rounded-xl border border-slate-700 transition-colors flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            <span>CSV</span>
          </button>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="bg-slate-900 border border-slate-800 p-3.5 sm:p-4 rounded-2xl flex flex-col gap-3 justify-between items-stretch">
        <div className="flex flex-col sm:flex-row gap-3 justify-between items-center w-full">
          {/* Search Input */}
          <div className="relative w-full sm:w-80">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
            <input
              type="text"
              placeholder="Search by ID, Phone, Customer..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full bg-slate-950 text-xs text-white rounded-xl pl-10 pr-4 py-2.5 border border-slate-800 focus:outline-none focus:border-brand-500 min-h-[42px]"
            />
          </div>

          <span className="text-xs text-slate-400 font-bold hidden sm:inline">
            {filteredOrders.length} Orders
          </span>
        </div>

        {/* Status Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto w-full pb-1 scrollbar-none">
          {["all", "pending", "confirmed", "packaging", "shipped", "delivered", "incomplete", "cancelled"].map((st) => (
            <button
              key={st}
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold capitalize whitespace-nowrap transition-colors min-h-[36px] ${
                statusFilter === st
                  ? "bg-brand-500 text-brand-dark shadow-sm"
                  : "bg-slate-950 text-slate-400 hover:text-white border border-slate-800"
              }`}
            >
              {st}
              {st === "incomplete" && incompleteCount > 0 ? ` (${incompleteCount})` : ""}
            </button>
          ))}
        </div>
      </div>

      {/* Floating / Sticky Bulk Actions Bar */}
      {selectedIds.length > 0 && (
        <div className="bg-brand-500/10 border border-brand-500/30 p-3 sm:p-4 rounded-2xl flex flex-wrap items-center justify-between gap-3 animate-in fade-in duration-200 shadow-lg">
          <div className="flex items-center gap-2">
            <span className="bg-brand-500 text-brand-dark font-black text-xs px-2.5 py-1 rounded-lg">
              {selectedIds.length} Selected
            </span>
            <span className="text-xs text-slate-300 font-bold hidden sm:inline">
              অর্ডার এক সাথে আপডেট বা ডিলিট করুন
            </span>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              disabled={bulkLoading}
              onClick={() => handleBulkStatusChange("confirmed")}
              className="bg-blue-600/80 hover:bg-blue-600 text-white font-bold text-xs px-3 py-1.5 rounded-xl transition-all flex items-center gap-1 min-h-[36px]"
            >
              Confirm All
            </button>
            <button
              type="button"
              disabled={bulkLoading}
              onClick={() => handleBulkStatusChange("shipped")}
              className="bg-indigo-600/80 hover:bg-indigo-600 text-white font-bold text-xs px-3 py-1.5 rounded-xl transition-all flex items-center gap-1 min-h-[36px]"
            >
              Ship All
            </button>
            <button
              type="button"
              disabled={bulkLoading}
              onClick={() => handleBulkSendCourier("steadfast")}
              className="bg-emerald-600/80 hover:bg-emerald-600 text-white font-bold text-xs px-3 py-1.5 rounded-xl transition-all flex items-center gap-1 min-h-[36px]"
            >
              Send Steadfast
            </button>
            <button
              type="button"
              disabled={bulkLoading}
              onClick={handleBulkDelete}
              className="bg-rose-600/80 hover:bg-rose-600 text-white font-bold text-xs px-3 py-1.5 rounded-xl transition-all flex items-center gap-1 min-h-[36px]"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete</span>
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="text-xs text-slate-400 hover:text-white px-2 py-1"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* MOBILE ORDERS CARD LIST (Touch-Friendly Phone View) */}
      <div className="space-y-3 md:hidden">
        {filteredOrders.length === 0 ? (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center text-slate-400 space-y-3">
            <Clock className="w-8 h-8 mx-auto text-slate-500" />
            <h4 className="text-white font-bold text-sm">No Orders Found</h4>
            <p className="text-xs text-slate-400">
              {search || statusFilter !== "all"
                ? "No orders match your filter criteria."
                : "No customer orders have been placed yet. New Cash on Delivery orders will appear here automatically."}
            </p>
          </div>
        ) : (
          filteredOrders.map((order) => {
            const statusStyle = getStatusColor(order.status);
            const trackingUrl = getCourierTrackingUrl(order.courierName, order.trackingCode);

            return (
              <div
                key={order.id}
                className={`bg-slate-900 border rounded-2xl p-4 space-y-3.5 shadow-md transition-all ${
                  selectedIds.includes(order.id) ? "border-brand-500 ring-1 ring-brand-500" : "border-slate-800"
                }`}
              >
                {/* Top Header: Checkbox, ID, Date, Amount */}
                <div className="flex items-center justify-between pb-2.5 border-b border-slate-800">
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => toggleSelect(order.id)}
                      className="p-1 text-slate-400 hover:text-white"
                    >
                      {selectedIds.includes(order.id) ? (
                        <CheckSquare className="w-4 h-4 text-brand-400" />
                      ) : (
                        <Square className="w-4 h-4 text-slate-600" />
                      )}
                    </button>
                    <div>
                      <span className="font-mono font-black text-brand-400 text-sm block">
                        #{order.id}
                      </span>
                      <span className="text-[10px] text-slate-400">
                        {new Date(order.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                      </span>
                    </div>
                  </div>
                  <div className="text-right">
                    <span className="font-black text-white text-sm block">
                      {formatPrice(order.totalAmount)}
                    </span>
                    {(order.discount || 0) > 0 && (
                      <span className="text-[10px] text-emerald-400 font-bold block">
                        -{formatPrice(order.discount)} Discount
                      </span>
                    )}
                    <span className="text-[10px] text-emerald-400 font-bold uppercase">Cash on Delivery</span>
                  </div>
                </div>

                {/* Customer Details */}
                <div className="space-y-1 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-white text-sm">{order.customerName}</span>
                    <a
                      href={`tel:${order.customerPhone}`}
                      className="inline-flex items-center gap-1 text-xs font-bold text-brand-400 bg-brand-500/10 px-2.5 py-1 rounded-lg border border-brand-500/20"
                    >
                      <Phone className="w-3 h-3" />
                      <span>{order.customerPhone}</span>
                    </a>
                  </div>
                  <p className="text-slate-300 text-xs line-clamp-2 mt-1">{order.customerAddress}</p>
                  <span className="inline-block text-[10px] text-slate-400 font-bold uppercase bg-slate-950 px-2 py-0.5 rounded border border-slate-800">
                    Zone: {order.deliveryZone.replace("_", " ")}
                  </span>
                </div>

                {/* Items Summary with Product Page Links */}
                <div className="bg-slate-950 p-3 rounded-2xl border border-slate-800/80 text-xs space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">
                      Ordered Items ({order.items.length}):
                    </span>
                    <button
                      type="button"
                      onClick={() => setSelectedProductsOrder(order)}
                      className="text-[11px] text-brand-400 hover:text-brand-300 font-bold flex items-center gap-1"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>View Products</span>
                    </button>
                  </div>

                  <div className="space-y-2">
                    {order.items.map((i, idx) => {
                      const { slug, image } = getProductInfo(i);
                      return (
                        <div key={idx} className="flex items-center gap-2.5 text-slate-300 text-[11px] bg-slate-900/60 p-2 rounded-xl border border-slate-800/60">
                          <div className="relative w-10 h-10 rounded-lg overflow-hidden shrink-0 border border-slate-800 bg-slate-900">
                            {image ? (
                              <Image src={image} alt={i.productName} fill className="object-cover" />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center text-slate-600">
                                <Package className="w-5 h-5" />
                              </div>
                            )}
                          </div>
                          <div className="flex-1 min-w-0">
                            {slug ? (
                              <a
                                href={`/products/${slug}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="font-bold text-white hover:text-brand-400 transition-colors line-clamp-1 flex items-center gap-1"
                                title="Open live product page"
                              >
                                <span>{i.productName}</span>
                                <ExternalLink className="w-3 h-3 text-brand-400 shrink-0" />
                              </a>
                            ) : (
                              <span className="font-bold text-white line-clamp-1">{i.productName}</span>
                            )}
                            <div className="flex items-center gap-1.5 text-[10px] text-slate-400 mt-0.5">
                              <span>Qty: <strong className="text-white">{i.quantity}</strong></span>
                              {i.variantName && (
                                <span className="bg-brand-500/10 text-brand-300 px-1.5 py-0.2 rounded font-medium truncate max-w-[120px]">
                                  {i.variantName}
                                </span>
                              )}
                            </div>
                          </div>
                          <span className="font-bold text-brand-400 shrink-0 text-xs">{formatPrice(i.total)}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Courier info (if assigned) */}
                {order.courierName && (
                  <div className="flex items-center justify-between text-xs bg-slate-800/50 p-2 rounded-xl border border-slate-700/50">
                    <div>
                      <span className="text-[10px] text-slate-400 block">Courier:</span>
                      <span className="font-bold text-white">{order.courierName}</span>
                    </div>
                    {order.trackingCode && (
                      <span className="font-mono text-brand-400 font-bold text-xs">
                        {order.trackingCode}
                      </span>
                    )}
                  </div>
                )}

                {/* Status Dropdown & Action Buttons */}
                <div className="pt-2 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <select
                    value={order.status}
                    onChange={(e) => handleStatusChange(order.id, e.target.value as OrderStatus)}
                    className={`text-xs font-bold rounded-xl px-3 py-2 border focus:outline-none cursor-pointer flex-1 min-h-[40px] ${statusStyle.bg} ${statusStyle.text} ${statusStyle.border}`}
                  >
                    <option value="pending" className="bg-slate-900 text-amber-400">Pending</option>
                    <option value="confirmed" className="bg-slate-900 text-blue-400">Confirmed</option>
                    <option value="packaging" className="bg-slate-900 text-purple-400">Packaging</option>
                    <option value="shipped" className="bg-slate-900 text-indigo-400">Shipped</option>
                    <option value="delivered" className="bg-slate-900 text-emerald-400">Delivered</option>
                    <option value="cancelled" className="bg-slate-900 text-rose-400">Cancelled</option>
                    <option value="returned" className="bg-slate-900 text-slate-400">Returned</option>
                  </select>

                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      onClick={() => setSelectedProductsOrder(order)}
                      className="p-2.5 rounded-xl bg-brand-500/10 hover:bg-brand-500/20 text-brand-400 border border-brand-500/30 min-h-[40px] min-w-[40px] flex items-center justify-center"
                      title="View Ordered Products & Live Page"
                    >
                      <Eye className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingOrder(order)}
                      className="p-2.5 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 text-amber-400 border border-amber-500/30 min-h-[40px] min-w-[40px] flex items-center justify-center"
                      title="Edit Order & Add Phone Deal Discount"
                    >
                      <Edit2 className="w-4 h-4" />
                    </button>
                    <a
                      href={getWhatsAppConfirmationLink(order)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="p-2.5 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 min-h-[40px] min-w-[40px] flex items-center justify-center"
                      title="1-Click WhatsApp Order Confirmation"
                    >
                      <MessageCircle className="w-4 h-4" />
                    </a>
                    <button
                      onClick={() => setSelectedFraudCheckOrder(order)}
                      className="p-2.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/20 min-h-[40px] min-w-[40px] flex items-center justify-center"
                      title="Check Fraud & Delivery Success Rate"
                    >
                      <ShieldAlert className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => {
                        setEditingCourierOrder(order);
                        setCourierFeedback(null);
                        setCourierName(order.courierName || "");
                        setTrackingCode(order.trackingCode || "");
                      }}
                      className="p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white min-h-[40px] min-w-[40px] flex items-center justify-center"
                      title="Courier Info"
                    >
                      <Truck className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => setSelectedInvoiceOrder(order)}
                      className="p-2.5 rounded-xl bg-brand-500/10 hover:bg-brand-500/20 text-brand-400 border border-brand-500/30 min-h-[40px] min-w-[40px] flex items-center justify-center"
                      title="Print Invoice"
                    >
                      <Printer className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => handleDeleteOrder(order.id)}
                      className="p-2.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/20 min-h-[40px] min-w-[40px] flex items-center justify-center"
                      title="Delete Order"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* DESKTOP ORDERS TABLE (Shown on md+ screens) */}
      <div className="hidden md:block bg-slate-900 border border-slate-800 rounded-3xl overflow-hidden shadow-xl">
        <div className="w-full">
          <table className="w-full text-left text-xs table-fixed">
            <thead className="bg-slate-950 text-slate-400 uppercase font-bold border-b border-slate-800 text-[11px]">
              <tr>
                <th className="p-3 w-10 text-center">
                  <button
                    type="button"
                    onClick={toggleSelectAll}
                    className="p-1 text-slate-400 hover:text-white"
                  >
                    {selectedIds.length === filteredOrders.length && filteredOrders.length > 0 ? (
                      <CheckSquare className="w-4 h-4 text-brand-400" />
                    ) : (
                      <Square className="w-4 h-4 text-slate-600" />
                    )}
                  </button>
                </th>
                <th className="p-3 w-[115px]">Order & Date</th>
                <th className="p-3 w-[23%]">Customer & Address</th>
                <th className="p-3 w-[25%]">Items</th>
                <th className="p-3 w-[110px]">Total</th>
                <th className="p-3 w-[155px]">Status & Courier</th>
                <th className="p-3 w-[156px] text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800 text-slate-200">
              {filteredOrders.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-12 text-center text-slate-400">
                    <div className="max-w-sm mx-auto space-y-3">
                      <div className="w-12 h-12 rounded-2xl bg-slate-800 text-slate-400 flex items-center justify-center mx-auto">
                        <Clock className="w-6 h-6" />
                      </div>
                      <h4 className="text-white font-bold text-sm">No Orders Found</h4>
                      <p className="text-xs text-slate-400">
                        {search || statusFilter !== "all"
                          ? "No orders match your filter criteria."
                          : "No customer orders have been placed yet. New Cash on Delivery orders will appear here automatically."}
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                filteredOrders.map((order) => {
                  const statusStyle = getStatusColor(order.status);
                  const trackingUrl = getCourierTrackingUrl(order.courierName, order.trackingCode);

                  return (
                    <tr
                      key={order.id}
                      className={`hover:bg-slate-800/40 transition-colors align-top ${
                        selectedIds.includes(order.id) ? "bg-brand-500/5" : ""
                      }`}
                    >
                      {/* Checkbox */}
                      <td className="p-3 text-center">
                        <button
                          type="button"
                          onClick={() => toggleSelect(order.id)}
                          className="p-1 text-slate-400 hover:text-white"
                        >
                          {selectedIds.includes(order.id) ? (
                            <CheckSquare className="w-4 h-4 text-brand-400" />
                          ) : (
                            <Square className="w-4 h-4 text-slate-600" />
                          )}
                        </button>
                      </td>

                      {/* ID & Date */}
                      <td className="p-3">
                        <span className="font-mono font-black text-brand-400 block break-all">
                          {order.id}
                        </span>
                        <span className="text-[10px] text-slate-400 block mt-0.5">
                          {new Date(order.createdAt).toLocaleDateString()}
                        </span>
                      </td>

                      {/* Customer & Address (Stacked & Wrapped) */}
                      <td className="p-3 break-words">
                        <span className="font-bold block text-white leading-snug">
                          {order.customerName}
                        </span>
                        <a
                          href={`tel:${order.customerPhone}`}
                          className="text-brand-400 hover:underline inline-flex items-center gap-1 mt-0.5 font-mono text-[11px]"
                        >
                          <Phone className="w-3 h-3 shrink-0" />
                          <span>{order.customerPhone}</span>
                        </a>
                        <p className="line-clamp-2 text-slate-300 text-[11px] mt-1 leading-snug break-words">
                          {order.customerAddress}
                        </p>
                        <span className="inline-block mt-1 text-[9.5px] text-brand-400/90 bg-brand-500/10 border border-brand-500/20 px-1.5 py-0.5 rounded uppercase font-bold">
                          {order.deliveryZone.replace("_", " ")}
                        </span>
                      </td>

                      {/* Items */}
                      <td className="p-3 min-w-0">
                        <div className="space-y-1.5">
                          {order.items.slice(0, 2).map((item, idx) => {
                            const { slug, image } = getProductInfo(item);
                            return (
                              <div key={idx} className="flex items-start gap-2 group/item">
                                <div className="relative w-8 h-8 rounded-lg overflow-hidden shrink-0 border border-slate-700 bg-slate-800">
                                  {image ? (
                                    <Image src={image} alt={item.productName} fill className="object-cover" />
                                  ) : (
                                    <div className="w-full h-full flex items-center justify-center text-slate-500">
                                      <Package className="w-4 h-4" />
                                    </div>
                                  )}
                                </div>
                                <div className="min-w-0 flex-1">
                                  {slug ? (
                                    <a
                                      href={`/products/${slug}`}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="font-bold text-white hover:text-brand-300 transition-colors line-clamp-2 inline-flex items-center gap-1 text-[11px] leading-snug break-words"
                                      title="Open live product page"
                                    >
                                      <span>{item.productName}</span>
                                      <ExternalLink className="w-2.5 h-2.5 text-brand-400 shrink-0" />
                                    </a>
                                  ) : (
                                    <span className="font-bold text-white text-[11px] line-clamp-2 leading-snug break-words">
                                      {item.productName}
                                    </span>
                                  )}
                                  <div className="flex flex-wrap items-center gap-1 text-[10px] text-slate-400 mt-0.5">
                                    <span className="font-mono text-brand-400 font-bold">{item.quantity}x</span>
                                    {item.variantName && (
                                      <span className="bg-slate-800 text-slate-300 px-1 py-0.2 rounded border border-slate-700 truncate max-w-[120px]">
                                        {item.variantName}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>
                            );
                          })}

                          {order.items.length > 2 && (
                            <button
                              type="button"
                              onClick={() => setSelectedProductsOrder(order)}
                              className="text-[10px] text-brand-400 hover:text-brand-300 font-bold flex items-center gap-1 mt-0.5"
                            >
                              <span>+ {order.items.length - 2} more product(s)...</span>
                            </button>
                          )}

                          <div className="pt-0.5 flex items-center gap-2 text-[10.5px]">
                            <button
                              type="button"
                              onClick={() => setSelectedProductsOrder(order)}
                              className="text-brand-400 hover:text-brand-300 font-bold inline-flex items-center gap-1 hover:underline"
                              title="Inspect ordered products in modal"
                            >
                              <Eye className="w-3 h-3" />
                              <span>View Details</span>
                            </button>
                          </div>
                        </div>
                      </td>

                      {/* Total */}
                      <td className="p-3">
                        <span className="font-black text-brand-400 block text-sm">
                          {formatPrice(order.totalAmount)}
                        </span>
                        {(order.discount || 0) > 0 && (
                          <span className="text-[10px] text-emerald-400 font-bold block">
                            -{formatPrice(order.discount)} off
                          </span>
                        )}
                        <span className="text-[10px] text-slate-400">COD</span>
                      </td>

                      {/* Status & Courier (Stacked) */}
                      <td className="p-3 space-y-2">
                        <select
                          value={order.status}
                          onChange={(e) => handleStatusChange(order.id, e.target.value as OrderStatus)}
                          className={`w-full text-[11px] font-bold rounded-xl px-2 py-1.5 border focus:outline-none cursor-pointer ${statusStyle.bg} ${statusStyle.text} ${statusStyle.border}`}
                        >
                          <option value="pending" className="bg-slate-900 text-amber-400">Pending</option>
                          <option value="confirmed" className="bg-slate-900 text-blue-400">Confirmed</option>
                          <option value="packaging" className="bg-slate-900 text-purple-400">Packaging</option>
                          <option value="shipped" className="bg-slate-900 text-indigo-400">Shipped</option>
                          <option value="delivered" className="bg-slate-900 text-emerald-400">Delivered</option>
                          <option value="cancelled" className="bg-slate-900 text-rose-400">Cancelled</option>
                          <option value="returned" className="bg-slate-900 text-slate-400">Returned</option>
                        </select>

                        {order.courierName ? (
                          <div className="space-y-0.5 bg-slate-950/70 p-1.5 rounded-lg border border-slate-800">
                            <span className="font-bold text-slate-300 block text-[10.5px] truncate">
                              {order.courierName}
                            </span>
                            {order.trackingCode && (
                              trackingUrl ? (
                                <a
                                  href={trackingUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-[10px] text-brand-400 hover:text-brand-300 font-mono inline-flex items-center gap-1 break-all"
                                >
                                  <span>{order.trackingCode}</span>
                                  <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                                </a>
                              ) : (
                                <span className="text-[10px] text-slate-400 font-mono block break-all">
                                  {order.trackingCode}
                                </span>
                              )
                            )}
                          </div>
                        ) : (
                          <button
                            onClick={() => {
                              setEditingCourierOrder(order);
                              setCourierFeedback(null);
                              setCourierName("");
                              setTrackingCode("");
                            }}
                            className="w-full text-[10px] font-bold text-brand-400 bg-brand-500/10 hover:bg-brand-500/20 px-2 py-1.5 rounded-lg border border-brand-500/30 transition-colors"
                          >
                            + Assign Courier
                          </button>
                        )}
                      </td>

                      {/* Actions (Wrapped 2-Row Grid) */}
                      <td className="p-3 text-right">
                        <div className="flex flex-wrap items-center justify-end gap-1.5 max-w-[148px] ml-auto">
                          <button
                            onClick={() => setSelectedProductsOrder(order)}
                            className="p-2 rounded-lg bg-brand-500/10 hover:bg-brand-500/20 text-brand-400 border border-brand-500/30 transition-colors"
                            title="View Ordered Products & Live Page"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => setEditingOrder(order)}
                            className="p-2 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 text-amber-400 border border-amber-500/30 transition-colors"
                            title="Edit Order & Add Phone Deal Discount"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <a
                            href={getWhatsAppConfirmationLink(order)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="p-2 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 transition-colors"
                            title="1-Click WhatsApp Order Confirmation"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                          </a>
                          <button
                            onClick={() => setSelectedFraudCheckOrder(order)}
                            className="p-2 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/20 transition-colors"
                            title="Check Fraud & Courier Delivery Rate"
                          >
                            <ShieldAlert className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => setSelectedInvoiceOrder(order)}
                            className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-brand-400 hover:text-white transition-colors"
                            title="Print Customer Invoice"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => {
                              setEditingCourierOrder(order);
                              setCourierFeedback(null);
                              setCourierName(order.courierName || "");
                              setTrackingCode(order.trackingCode || "");
                            }}
                            className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition-colors"
                            title="Update Courier Info"
                          >
                            <Truck className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => handleDeleteOrder(order.id)}
                            className="p-2 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 hover:text-rose-300 transition-colors"
                            title="Delete Order"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Ordered Products & Live Page Modal */}
      {selectedProductsOrder && (
        <OrderProductsModal
          order={selectedProductsOrder}
          products={products}
          onClose={() => setSelectedProductsOrder(null)}
          onEditOrder={(o) => setEditingOrder(o)}
          onOpenInvoice={(o) => setSelectedInvoiceOrder(o)}
          onOpenFraudCheck={(o) => setSelectedFraudCheckOrder(o)}
          onOpenCourier={(o) => {
            setEditingCourierOrder(o);
            setCourierFeedback(null);
            setCourierName(o.courierName || "");
            setTrackingCode(o.trackingCode || "");
          }}
        />
      )}

      {/* Edit Order & Phone Deal Modal */}
      {editingOrder && (
        <OrderEditModal
          order={editingOrder}
          products={products}
          settings={settings}
          onClose={() => setEditingOrder(null)}
          onSaved={(updatedOrder) => {
            setOrders((prev) =>
              prev.map((o) => (o.id === updatedOrder.id ? updatedOrder : o))
            );
            setEditingOrder(null);
            showToast(`Order #${updatedOrder.id} updated (${formatPrice(updatedOrder.totalAmount)})`);
          }}
        />
      )}

      {/* Printable Invoice Modal */}
      {selectedInvoiceOrder && (
        <OrderInvoiceModal
          order={selectedInvoiceOrder}
          settings={settings}
          onClose={() => setSelectedInvoiceOrder(null)}
        />
      )}

      {/* Fraud Verification Modal */}
      {selectedFraudCheckOrder && (
        <FraudCheckModal
          phone={selectedFraudCheckOrder.customerPhone}
          customerName={selectedFraudCheckOrder.customerName}
          customerAddress={selectedFraudCheckOrder.customerAddress}
          orderId={selectedFraudCheckOrder.id}
          onClose={() => setSelectedFraudCheckOrder(null)}
        />
      )}

      {/* Courier Assignment Modal */}
      {editingCourierOrder && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 max-w-lg w-full shadow-2xl space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div className="flex items-center gap-2 text-white font-bold">
                <Truck className="w-5 h-5 text-brand-400" />
                <span>Courier Dispatch for Order #{editingCourierOrder.id}</span>
              </div>
              <button
                onClick={() => setEditingCourierOrder(null)}
                className="text-slate-400 hover:text-white p-1 rounded-full hover:bg-slate-800 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Order Brief */}
            <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 text-xs space-y-1">
              <div className="flex justify-between font-bold text-white">
                <span>{editingCourierOrder.customerName} ({editingCourierOrder.customerPhone})</span>
                <span className="text-brand-400">COD: {formatPrice(editingCourierOrder.totalAmount)}</span>
              </div>
              <p className="text-slate-400 truncate">{editingCourierOrder.customerAddress}</p>
            </div>

            {/* Real-time Feedback Status Banner */}
            {courierFeedback && (
              <div
                className={`p-4 rounded-2xl border transition-all animate-in fade-in duration-200 ${
                  courierFeedback.type === "success"
                    ? "bg-emerald-950/60 border-emerald-500/60 text-emerald-200"
                    : "bg-rose-950/60 border-rose-500/60 text-rose-200"
                }`}
              >
                <div className="flex items-start gap-3">
                  {courierFeedback.type === "success" ? (
                    <div className="p-2 rounded-xl bg-emerald-500/20 text-emerald-400 shrink-0">
                      <CheckCircle2 className="w-5 h-5" />
                    </div>
                  ) : (
                    <div className="p-2 rounded-xl bg-rose-500/20 text-rose-400 shrink-0">
                      <AlertCircle className="w-5 h-5" />
                    </div>
                  )}
                  <div className="space-y-1.5 text-xs flex-1">
                    <div className="flex items-center justify-between">
                      <span className="font-black text-sm">
                        {courierFeedback.type === "success" ? "✅ সফল হয়েছে (Dispatched Successfully)" : "❌ কুরিয়ারে পাঠাতে ব্যর্থ হয়েছে (Failed)"}
                      </span>
                      <button
                        onClick={() => setCourierFeedback(null)}
                        className="text-slate-400 hover:text-white text-xs px-2 py-0.5 rounded-lg bg-slate-800/80 hover:bg-slate-800"
                      >
                        Dismiss
                      </button>
                    </div>
                    <p className="font-semibold text-xs leading-relaxed">{courierFeedback.message}</p>
                    
                    {courierFeedback.trackingCode && (
                      <div className="mt-2 pt-2 border-t border-emerald-800/50 flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-mono font-bold text-emerald-300">
                          Tracking Code: <strong>{courierFeedback.trackingCode}</strong>
                        </span>
                        {courierFeedback.consignmentId && (
                          <span className="text-[11px] text-slate-300 font-mono">
                            CID: {courierFeedback.consignmentId}
                          </span>
                        )}
                      </div>
                    )}

                    {courierFeedback.type === "error" && (
                      <div className="mt-2 pt-2 border-t border-rose-800/50 text-[11px] text-rose-300/90 leading-relaxed">
                        💡 <strong>পরামর্শ:</strong> একাউন্ট সংক্রান্ত কোনো সমস্যা থাকলে <strong>Admin &gt; Settings &gt; Courier Integration</strong> এ গিয়ে API Key ও Secret Key যাচাই করুন অথবা টেস্ট কানেকশন চালান।
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* SECTION 1: 1-CLICK AUTOMATED API DISPATCH */}
            <div className="space-y-3">
              <span className="text-[10px] uppercase font-extrabold tracking-wider text-emerald-400 block">
                ⚡ 1-Click Automated Courier API Dispatch
              </span>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* Steadfast 1-Click Dispatch */}
                <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 flex flex-col justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <div className="w-2 h-2 rounded-full bg-emerald-500" />
                      <span className="font-bold text-xs text-white">Steadfast Courier</span>
                    </div>
                    <p className="text-[10px] text-slate-400 mt-1">
                      {settings?.steadfastApiKey ? "API Connected & Ready" : "Requires API Key in Settings"}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={sendingCourier !== null}
                    onClick={() => handleSendToCourier("steadfast")}
                    className="w-full bg-emerald-600 hover:bg-emerald-700 active:scale-95 disabled:opacity-50 text-white font-black text-xs py-2.5 px-3 rounded-xl transition-all shadow-md flex items-center justify-center gap-1.5 min-h-[38px]"
                  >
                    {sendingCourier === "steadfast" ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Sending to Steadfast...</span>
                      </>
                    ) : (
                      <>
                        <Truck className="w-3.5 h-3.5" />
                        <span>Send to Steadfast API</span>
                      </>
                    )}
                  </button>
                </div>

                {/* Pathao 1-Click Dispatch */}
                <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 flex flex-col justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <div className="w-2 h-2 rounded-full bg-rose-500" />
                      <span className="font-bold text-xs text-white">Pathao Courier</span>
                    </div>
                    <p className="text-[10px] text-slate-400 mt-1">
                      {settings?.pathaoClientId ? "API Connected & Ready" : "Requires API Keys in Settings"}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={sendingCourier !== null}
                    onClick={() => handleSendToCourier("pathao")}
                    className="w-full bg-rose-600 hover:bg-rose-700 active:scale-95 disabled:opacity-50 text-white font-black text-xs py-2.5 px-3 rounded-xl transition-all shadow-md flex items-center justify-center gap-1.5 min-h-[38px]"
                  >
                    {sendingCourier === "pathao" ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Sending to Pathao...</span>
                      </>
                    ) : (
                      <>
                        <Truck className="w-3.5 h-3.5" />
                        <span>Send to Pathao API</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>

            {/* SECTION 2: MANUAL COURIER INPUT / OVERRIDE */}
            <div className="space-y-3 pt-3 border-t border-slate-800">
              <span className="text-[10px] uppercase font-extrabold tracking-wider text-slate-400 block">
                ✍️ Manual Courier Assignment &amp; Tracking Code
              </span>

              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-bold text-slate-300 uppercase mb-1">
                    Courier Company
                  </label>
                  <select
                    value={courierName}
                    onChange={(e) => setCourierName(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 text-xs text-white rounded-xl p-3 focus:outline-none focus:border-brand-500"
                  >
                    <option value="">Select courier partner...</option>
                    <option value="Steadfast Courier">Steadfast Courier</option>
                    <option value="Pathao Courier">Pathao Courier</option>
                    <option value="RedX Logistics">RedX Logistics</option>
                    <option value="Paperfly">Paperfly</option>
                    <option value="Sundarban Courier">Sundarban Courier</option>
                    <option value="SA Paribahan">SA Paribahan</option>
                    <option value="eCourier">eCourier</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-300 uppercase mb-1">
                    Consignment / Tracking Number
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. ST-88991204 or Pathao CID"
                    value={trackingCode}
                    onChange={(e) => setTrackingCode(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 text-xs text-white rounded-xl p-3 focus:outline-none focus:border-brand-500 font-mono"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingCourierOrder(null)}
                  className="px-4 py-2.5 rounded-xl text-xs font-bold text-slate-400 hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveCourier}
                  className="px-5 py-2.5 rounded-xl text-xs font-black bg-brand-500 hover:bg-brand-600 text-brand-dark transition-all"
                >
                  Save Manual Info
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Sticky Bulk Action Toolbar */}
      {selectedIds.length > 0 && (
        <div className="fixed bottom-4 inset-x-4 max-w-2xl mx-auto z-40 bg-slate-900/95 backdrop-blur-md border border-brand-500/50 p-3.5 rounded-2xl shadow-2xl flex flex-wrap items-center justify-between gap-2.5 animate-in slide-in-from-bottom-4 text-xs">
          <div className="flex items-center gap-2">
            <span className="w-6 h-6 rounded-full bg-brand-500 text-brand-dark font-black flex items-center justify-center text-xs">
              {selectedIds.length}
            </span>
            <span className="font-bold text-white">অর্ডার সিলেক্টেড</span>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              disabled={bulkLoading}
              onClick={() => handleBulkStatusChange("confirmed")}
              className="bg-blue-600 hover:bg-blue-500 text-white font-bold px-3 py-1.5 rounded-xl disabled:opacity-50"
            >
              Mark Confirmed
            </button>
            <button
              disabled={bulkLoading}
              onClick={() => handleBulkSendCourier("steadfast")}
              className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-3 py-1.5 rounded-xl disabled:opacity-50 flex items-center gap-1"
            >
              <Truck className="w-3.5 h-3.5" />
              <span>Send to Steadfast</span>
            </button>
            <button
              disabled={bulkLoading}
              onClick={() => setSelectedIds([])}
              className="bg-slate-800 hover:bg-slate-700 text-slate-300 px-2.5 py-1.5 rounded-xl"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {/* Help Guide Modal */}
      <HelpGuideModal isOpen={isHelpOpen} onClose={() => setIsHelpOpen(false)} />
    </div>
  );
}
