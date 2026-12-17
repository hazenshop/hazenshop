"use client";

import React, { useEffect, useState } from "react";
import Image from "next/image";
import { getFallbackImageUrl, getOptimizedImageUrl } from "@/lib/utils";

export default function ProductGallery({ images, name }: { images: string[]; name: string }) {
  const [selectedImage, setSelectedImage] = useState(0);
  const displayImages = images.length > 0 ? images : ["/logo.jpg"];
  const [resolvedImages, setResolvedImages] = useState<string[]>(() =>
    displayImages.map((u) => getOptimizedImageUrl(u, 900))
  );

  useEffect(() => {
    setResolvedImages((images.length > 0 ? images : ["/logo.jpg"]).map((u) => getOptimizedImageUrl(u, 900)));
  }, [images]);

  const handleImgError = (idx: number) => {
    setResolvedImages((prev) => {
      const current = prev[idx];
      const next = getFallbackImageUrl(current);
      if (next === current) return prev;
      const copy = [...prev];
      copy[idx] = next;
      return copy;
    });
  };

  return (
    <div className="flex flex-col-reverse md:flex-row gap-4">
      {/* Thumbnail column */}
      {resolvedImages.length > 1 && (
        <div className="flex md:flex-col gap-2.5 overflow-x-auto md:overflow-y-auto shrink-0 pb-1 md:pb-0">
          {resolvedImages.map((img, idx) => (
            <button
              key={idx}
              onClick={() => setSelectedImage(idx)}
              className={`relative w-16 h-16 sm:w-20 sm:h-20 rounded-xl overflow-hidden shrink-0 transition-all ${
                selectedImage === idx
                  ? "ring-2 ring-brand-dark shadow-subtle opacity-100"
                  : "border border-black/[0.06] hover:border-black/20 opacity-70 hover:opacity-100"
              }`}
            >
              <Image
                src={img}
                alt={`${name} ${idx + 1}`}
                fill
                onError={() => handleImgError(idx)}
                className="object-cover"
              />
            </button>
          ))}
        </div>
      )}

      {/* Main Image */}
      <div className="relative flex-1 aspect-square rounded-2xl overflow-hidden bg-[#f4f2ee] border border-black/[0.06] shadow-subtle group">
        <Image
          src={resolvedImages[selectedImage] || "/logo.jpg"}
          alt={name}
          fill
          priority
          onError={() => handleImgError(selectedImage)}
          className="object-cover object-center group-hover:scale-105 transition-transform duration-700 ease-out"
        />
      </div>
    </div>
  );
}

