import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const order = await db.getOrderById(id);
    if (!order) {
      return NextResponse.json({ error: "Order not found" }, { status: 404 });
    }
    return NextResponse.json({ order });
  } catch (error) {
    return NextResponse.json({ error: "Failed to fetch order" }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const body = await req.json();

    const isFullOrderEdit =
      body.customerName !== undefined ||
      body.customerPhone !== undefined ||
      body.customerAddress !== undefined ||
      body.deliveryZone !== undefined ||
      body.deliveryFee !== undefined ||
      body.discount !== undefined ||
      body.notes !== undefined ||
      Array.isArray(body.items);

    if (isFullOrderEdit) {
      if (Array.isArray(body.items) && body.items.length === 0) {
        return NextResponse.json({ error: "Order must contain at least one item." }, { status: 400 });
      }
      const updated = await db.updateOrder(id, body);
      if (!updated) {
        return NextResponse.json({ error: "Order not found" }, { status: 404 });
      }
      return NextResponse.json({ success: true, order: updated });
    }

    const updated = await db.updateOrderStatus(id, body.status, {
      courierName: body.courierName,
      trackingCode: body.trackingCode,
    });

    if (!updated) {
      return NextResponse.json({ error: "Order not found" }, { status: 404 });
    }
    return NextResponse.json({ success: true, order: updated });
  } catch (error) {
    return NextResponse.json({ error: "Failed to update order" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const success = await db.deleteOrder(id);
    if (!success) {
      return NextResponse.json({ error: "Order not found" }, { status: 404 });
    }
    return NextResponse.json({ success: true, message: "Order deleted successfully" });
  } catch (error) {
    return NextResponse.json({ error: "Failed to delete order" }, { status: 500 });
  }
}
