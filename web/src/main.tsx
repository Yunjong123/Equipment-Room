import React from 'react';
import ReactDOM from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from './auth';
import { App, RouteError } from './pages/App';
import { Catalog } from './pages/Catalog';
import { EquipmentPage } from './pages/EquipmentPage';
import { BookingsPage, BookingPage } from './pages/Bookings';
import { StaffDashboard } from './pages/StaffDashboard';
import { EquipmentEditor } from './pages/EquipmentEditor';
import { IssuesPage } from './pages/Issues';
import './styles.css';

const client = new QueryClient({
  defaultOptions: {
    queries: { retry: false, staleTime: 15_000 }, mutations: { retry: false },
  }
});
const router = createBrowserRouter([{
  element: <App />,
  errorElement: <RouteError />,
  children: [
    { path: '/', element: <Catalog /> },
    { path: '/equipment/:id', element: <EquipmentPage /> },
    { path: '/bookings', element: <BookingsPage /> },
    { path: '/bookings/:id', element: <BookingPage /> },
    { path: '/issues', element: <IssuesPage /> },
    { path: '/staff', element: <StaffDashboard /> },
    { path: '/staff/bookings', element: <BookingsPage staff /> },
    { path: '/staff/equipment/new', element: <EquipmentEditor /> },
    { path: '/staff/equipment/:id/edit', element: <EquipmentEditor /> },
    { path: '*', element: <RouteError /> },
  ],
}]);
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={client}>
      <AuthProvider><RouterProvider router={router} /></AuthProvider>
    </QueryClientProvider>
  </React.StrictMode>,
);
