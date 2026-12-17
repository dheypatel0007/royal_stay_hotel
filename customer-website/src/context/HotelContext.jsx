import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabaseClient';
import { fetchPublicHotelOverview } from '../lib/hotelApi';

const HotelContext = createContext(null);

export function HotelProvider({ children }) {
  const [siteData, setSiteData] = useState({
    hotel: {
      hotel_name: 'ROYAL STAY HOTEL',
      tagline: 'Your Comfort, Our Royal Hospitality.',
      currency_symbol: '₹',
      check_in_time: '12:00',
      check_out_time: '11:00',
      online_booking_enabled: false,
    },
    roomTypes: [],
    facilities: [],
    gallery: [],
    reviews: [],
  });
  const [loadingSite, setLoadingSite] = useState(true);
  const [siteError, setSiteError] = useState('');
  const [customerUser, setCustomerUser] = useState(null);
  const [customerAccountError, setCustomerAccountError] = useState('');

  const loadSite = useCallback(async () => {
    try {
      const overview = await fetchPublicHotelOverview();
      setSiteData(overview);
      setSiteError('');
    } catch (error) {
      console.error('[ROYAL STAY HOTEL Website] Public hotel data failed to load.', error);
      setSiteError(error.message || 'Public hotel information could not be loaded.');
    } finally {
      setLoadingSite(false);
    }
  }, []);

  const linkCustomerAccount = useCallback(() => {
    window.setTimeout(() => {
      supabase.rpc('link_customer_account')
        .then(({ error }) => {
          if (error) throw error;
          setCustomerAccountError('');
        })
        .catch((error) => {
          console.error('[ROYAL STAY HOTEL Website] Customer booking link failed.', error);
          setCustomerAccountError(error.message || 'Unable to link earlier bookings to this account.');
        });
    }, 0);
  }, []);

  useEffect(() => {
    loadSite();

    supabase.auth.getSession().then(({ data, error }) => {
      if (error) {
        console.error('[ROYAL STAY HOTEL Website] Customer session lookup failed.', error);
        setCustomerAccountError(error.message || 'Unable to verify your customer session.');
      }
      setCustomerUser(data?.session?.user || null);
    }).catch((error) => {
      console.error('[ROYAL STAY HOTEL Website] Customer session lookup failed.', error);
      setCustomerAccountError(error.message || 'Unable to verify your customer session.');
    });

    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      setCustomerUser(session?.user || null);
      if (session?.user) {
        linkCustomerAccount();
      } else {
        setCustomerAccountError('');
      }
    });

    const ch = supabase
      .channel('rsh-public-site')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'public_hotel_info' }, () => {
        loadSite();
      })
      .subscribe();

    return () => {
      sub?.subscription?.unsubscribe();
      supabase.removeChannel(ch);
    };
  }, [loadSite, linkCustomerAccount]);

  const value = useMemo(
    () => ({
      ...siteData,
      loadingSite,
      siteError,
      customerUser,
      customerAccountError,
      refreshSite: loadSite,
      signOutCustomer: () => supabase.auth.signOut(),
    }),
    [siteData, loadingSite, siteError, customerUser, customerAccountError, loadSite]
  );

  return <HotelContext.Provider value={value}>{children}</HotelContext.Provider>;
}

export function useHotel() {
  return useContext(HotelContext);
}
