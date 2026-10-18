'use client';

import { useState, useEffect } from 'react';
import Navbar from '@/components/Navbar';
import HeroCarousel from '@/components/HeroCarousel';
import AboutSection from '@/components/AboutSection';
import RoomsSection from '@/components/RoomsSection';
import TravelAndRentalsSection from '@/components/TravelAndRentalsSection';
import ReviewsSection from '@/components/ReviewsSection';
import LocationSection from '@/components/LocationSection';
import Footer from '@/components/Footer';
import FloatingCTA from '@/components/FloatingCTA';
import InquiryModal from '@/components/InquiryModal';
import BookingModal from '@/components/BookingModal';
import AvailabilityModal from '@/components/AvailabilityModal';
import { RoomConfig } from '@/components/RoomGuestSelector';
import { todayInIST, tomorrowInIST } from '@/lib/tariff-calculator';

import { Room, HeroSlide, AboutSectionData, SiteInfo, Review } from '@/types';
import { resolveSiteContent, SiteContent } from '@/lib/site-content';

interface HomePageProps {
  /** Content read on the server (src/app/page.tsx), so it is in the initial HTML. */
  initialContent: SiteContent;
  /** Server-rendered sections placed between Reviews and Location (FAQ). */
  faqSection?: React.ReactNode;
}

export default function HomePage({ initialContent, faqSection }: HomePageProps) {
  // The server (the page render, then /api/rooms and /api/cms) is the only source of truth.
  // The page arrives with the server copy; the browser refreshes it once on load so an admin
  // change shows at once even while the cached page is being regenerated.
  const [rooms, setRooms] = useState<Room[]>(initialContent.rooms);
  const [heroSlides, setHeroSlides] = useState<HeroSlide[]>(initialContent.heroSlides);
  const [aboutData, setAboutData] = useState<AboutSectionData>(initialContent.aboutData);
  const [siteInfo, setSiteInfo] = useState<SiteInfo>(initialContent.siteInfo);
  const [reviews, setReviews] = useState<Review[]>(initialContent.reviews);

  // Modal states
  const [inquiryModalOpen, setInquiryModalOpen] = useState(false);
  const [selectedInquiryRoom, setSelectedInquiryRoom] = useState<Room | null>(null);
  const [searchDates, setSearchDates] = useState<{ checkIn: string; checkOut: string; guests: number } | null>(null);

  const [bookingModalOpen, setBookingModalOpen] = useState(false);
  const [selectedBookingRoom, setSelectedBookingRoom] = useState<Room | null>(null);
  const [bookingDates, setBookingDates] = useState<{ checkIn: string; checkOut: string } | null>(null);
  const [bookingMealPlan, setBookingMealPlan] = useState<'EP' | 'CP' | 'MAP' | 'AP'>('CP');
  const [bookingRoomsConfig, setBookingRoomsConfig] = useState<RoomConfig[] | undefined>(undefined);

  const [availabilityModalOpen, setAvailabilityModalOpen] = useState(false);
  const [availabilityDates, setAvailabilityDates] = useState<{
    checkIn?: string;
    checkOut?: string;
    roomsCount?: number;
    roomsConfig?: RoomConfig[];
    initialStep?: 'form' | 'results';
  }>({
    initialStep: 'form',
  });

  // Fetch live CMS data and rooms on mount
  useEffect(() => {
    async function loadData() {
      try {
        const [roomsRes, cmsRes] = await Promise.all([
          fetch('/api/rooms', { cache: 'no-store' }).then((r) => r.json()).catch(() => null),
          fetch('/api/cms', { cache: 'no-store' }).then((r) => r.json()).catch(() => null),
        ]);

        // Same resolution rules as the server render; a failed request keeps the server copy
        const liveRooms = roomsRes?.success && Array.isArray(roomsRes.data) && roomsRes.data.length > 0 ? roomsRes.data : null;
        if (liveRooms) setRooms(liveRooms);
        if (cmsRes?.success && cmsRes.data) {
          const next = resolveSiteContent(liveRooms, cmsRes.data);
          if (cmsRes.data.heroSlides?.length > 0) setHeroSlides(next.heroSlides);
          if (cmsRes.data.aboutData?.headline) setAboutData(next.aboutData);
          if (cmsRes.data.siteInfo?.name) setSiteInfo(next.siteInfo);
          if (cmsRes.data.reviews?.length > 0) setReviews(next.reviews);
        }
      } catch (err) {
        console.warn('Live content unavailable; showing default content:', err);
      }
    }
    loadData();
  }, []);

  const [stayDates, setStayDates] = useState<{ checkIn: string; checkOut: string }>(() => {
    // IST calendar dates (toISOString() is UTC and showed "yesterday" in India before 5:30am)
    const today = todayInIST();
    const tomorrow = tomorrowInIST();
    return { checkIn: today, checkOut: tomorrow };
  });

  const handleOpenGeneralInquiry = (initialDates?: { checkIn: string; checkOut: string; guests: number }) => {
    setSelectedInquiryRoom(null);
    if (initialDates) {
      setSearchDates(initialDates);
    }
    setInquiryModalOpen(true);
  };

  const handleEnquireRoom = (room: Room, dates?: { checkIn: string; checkOut: string }) => {
    setSelectedInquiryRoom(room);
    if (dates) {
      setSearchDates({ checkIn: dates.checkIn, checkOut: dates.checkOut, guests: 2 });
    }
    setInquiryModalOpen(true);
  };

  const handleBookRoom = (
    room: Room,
    dates?: { checkIn: string; checkOut: string },
    mealPlan?: 'EP' | 'CP' | 'MAP' | 'AP',
    roomsConfig?: RoomConfig[]
  ) => {
    setSelectedBookingRoom(room);
    if (dates) {
      setBookingDates(dates);
      setStayDates(dates);
    }
    if (mealPlan) {
      setBookingMealPlan(mealPlan);
    }
    if (roomsConfig) {
      setBookingRoomsConfig(roomsConfig);
    }
    setBookingModalOpen(true);
  };

  const handleOpenAvailability = (params?: {
    checkIn?: string;
    checkOut?: string;
    roomsCount?: number;
    roomsConfig?: RoomConfig[];
    step?: 'form' | 'results';
  }) => {
    const effIn = params?.checkIn || stayDates.checkIn;
    const effOut = params?.checkOut || stayDates.checkOut;
    setAvailabilityDates({
      checkIn: effIn,
      checkOut: effOut,
      roomsCount: params?.roomsCount,
      roomsConfig: params?.roomsConfig,
      initialStep: params?.step || (params?.checkIn ? 'results' : 'form'),
    });
    if (params?.roomsConfig) {
      setBookingRoomsConfig(params.roomsConfig);
    }
    setAvailabilityModalOpen(true);
  };

  return (
    <main className="relative min-h-screen bg-[#faf8f5] text-forest-950 pb-20 sm:pb-16">
      {/* 1. Sticky Navigation */}
      <Navbar
        homestayName={siteInfo.name}
        phone={siteInfo.phone}
        whatsapp={siteInfo.whatsapp}
        onOpenInquiry={() => handleOpenGeneralInquiry()}
        onCheckAvailability={() => handleOpenAvailability({ step: 'form' })}
      />

      {/* 2. Hero Carousel */}
      <HeroCarousel
        slides={heroSlides}
        rooms={rooms}
        onOpenInquiry={handleOpenGeneralInquiry}
        onBookRoom={handleBookRoom}
        onCheckAvailability={(dates) => {
          setStayDates({ checkIn: dates.checkIn, checkOut: dates.checkOut });
          handleOpenAvailability({
            checkIn: dates.checkIn,
            checkOut: dates.checkOut,
            roomsCount: dates.roomsCount,
            roomsConfig: dates.roomsConfig,
            step: 'results',
          });
        }}
      />

      {/* 3. About Section */}
      <AboutSection data={aboutData} />

      {/* 4. Rooms & Rates Grid with Live Dynamic Pricing */}
      <RoomsSection
        rooms={rooms}
        onBookRoom={handleBookRoom}
        onEnquireRoom={handleEnquireRoom}
        initialDates={stayDates}
        onDatesChange={setStayDates}
      />

      {/* 5. Himalayan Travel, Transfers & Bike Rentals (Upsell & Seasonal Tariffs) */}
      <TravelAndRentalsSection
        whatsappNumber={siteInfo.whatsapp}
        onOpenBookingModal={() => setBookingModalOpen(true)}
      />

      {/* 6. Google Reviews Summary Section */}
      <ReviewsSection
        reviews={reviews}
        googleBusinessUrl={siteInfo.google_business_url}
      />

      {/* 7. Frequently asked questions (server-rendered) */}
      {faqSection}

      {/* 8. Location & Getting Here */}
      <LocationSection siteInfo={siteInfo} />

      {/* 7. Footer */}
      <Footer siteInfo={siteInfo} />

      {/* 8. Fixed Floating CTA Bar at Bottom */}
      <FloatingCTA
        whatsappNumber={siteInfo.whatsapp}
        phoneNumber={siteInfo.phone}
        homestayName={siteInfo.name}
        onOpenInquiry={() => handleOpenGeneralInquiry()}
      />

      {/* 9. Inquiry Popup Modal (Saves to Supabase) */}
      <InquiryModal
        isOpen={inquiryModalOpen}
        onClose={() => setInquiryModalOpen(false)}
        rooms={rooms}
        selectedRoom={selectedInquiryRoom}
        initialDates={searchDates}
        whatsappNumber={siteInfo.whatsapp}
      />

      {/* 10. Direct Booking Modal (Goibibo Multi-Room Architecture) */}
      <BookingModal
        isOpen={bookingModalOpen}
        onClose={() => setBookingModalOpen(false)}
        room={selectedBookingRoom}
        rooms={rooms}
        initialDates={bookingDates}
        initialMealPlan={bookingMealPlan}
        initialRoomsConfig={bookingRoomsConfig}
        whatsappNumber={siteInfo.whatsapp}
      />

      {/* 11. Live Room Inventory & Availability Modal */}
      <AvailabilityModal
        isOpen={availabilityModalOpen}
        onClose={() => setAvailabilityModalOpen(false)}
        rooms={rooms}
        initialCheckIn={availabilityDates.checkIn}
        initialCheckOut={availabilityDates.checkOut}
        initialRoomsCount={availabilityDates.roomsCount}
        initialRoomsConfig={availabilityDates.roomsConfig}
        initialStep={availabilityDates.initialStep}
        onBookRoom={handleBookRoom}
        onOpenInquiry={handleOpenGeneralInquiry}
      />
    </main>
  );
}
