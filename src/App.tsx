/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from "react";
import { Sidebar, NavView } from "./components/Sidebar.tsx";
import { MobileNav } from "./components/MobileNav.tsx";
import { Header } from "./components/Header.tsx";
import { LandingView } from "./views/LandingView.tsx";
import { DashboardView } from "./views/DashboardView.tsx";
import { ProductsView } from "./views/ProductsView.tsx";
import { AddProductView } from "./views/AddProductView.tsx";
import { ExtractionView } from "./views/ExtractionView.tsx";
import { ClaimCopilotView } from "./views/ClaimCopilotView.tsx";
import { WarrantyIntelView } from "./views/WarrantyIntelView.tsx";
import { ClaimHistoryView } from "./views/ClaimHistoryView.tsx";
import { ServiceHistoryView } from "./views/ServiceHistoryView.tsx";
import { NotificationsView } from "./views/NotificationsView.tsx";
import { SettingsView } from "./views/SettingsView.tsx";
import { PrivacyDocsView } from "./views/PrivacyDocsView.tsx";
import { AuthModal } from "./views/AuthModal.tsx";
import {
  getUserProfile,
  getProducts,
  getWarranties,
  getClaims,
  getDocuments,
  getServiceHistory,
  getNotifications,
  subscribeToStore,
  isDemoModeActive,
  setDemoMode,
  isProductsLoading,
  getProductsSyncError,
  refreshProductsFromCloud,
} from "./services/storageService.ts";
import { checkServerHealth } from "./services/apiClient.ts";
import type {
  ProductItem,
  WarrantyRecord,
  ClaimRecord,
  UploadedDocument,
  ServiceRecord,
  NotificationRecord,
  UserProfile,
} from "./types/warranty.ts";
import { AlertCircle, PowerOff } from "lucide-react";
import { AuthProvider, useAuth } from "./context/AuthContext.tsx";

function AppContent() {
  const { user: authUser, loading: authLoading } = useAuth();
  const [currentView, setCurrentView] = useState<NavView>("dashboard");
  const [user, setUser] = useState<UserProfile>(authUser || getUserProfile());
  const [products, setProducts] = useState<ProductItem[]>(getProducts());
  const [warranties, setWarranties] = useState<WarrantyRecord[]>(getWarranties());
  const [claims, setClaims] = useState<ClaimRecord[]>(getClaims());
  const [documents, setDocuments] = useState<UploadedDocument[]>(getDocuments());
  const [services, setServices] = useState<ServiceRecord[]>(getServiceHistory());
  const [notifications, setNotifications] = useState<NotificationRecord[]>(getNotifications());
  const [selectedProductIdForClaim, setSelectedProductIdForClaim] = useState<string | undefined>();
  const [focusedProductRequest, setFocusedProductRequest] = useState<{
    productId: string;
    tab?: "specs" | "warranty";
    nonce: number;
  } | null>(null);
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [geminiReady, setGeminiReady] = useState(true);
  const [isDemoMode, setIsDemoMode] = useState<boolean>(isDemoModeActive());
  const [productsLoading, setProductsLoading] = useState<boolean>(isProductsLoading());
  const [productsSyncError, setProductsSyncError] = useState<string | null>(getProductsSyncError());

  // Sync user when auth state updates
  useEffect(() => {
    if (authUser) {
      setUser(authUser);
    }
  }, [authUser]);

  // Sync state from storage service
  const refreshState = () => {
    setUser(getUserProfile());
    setProducts(getProducts());
    setWarranties(getWarranties());
    setClaims(getClaims());
    setDocuments(getDocuments());
    setServices(getServiceHistory());
    setNotifications(getNotifications());
    setIsDemoMode(isDemoModeActive());
    setProductsLoading(isProductsLoading());
    setProductsSyncError(getProductsSyncError());
  };

  useEffect(() => {
    refreshState();
    const unsubscribe = subscribeToStore(refreshState);
    checkServerHealth().then((h) => {
      setGeminiReady(h.geminiConfigured);
    });
    return () => unsubscribe();
  }, []);

  const unreadNotificationsCount = notifications.filter((n) => !n.read).length;
  const selectedProductForClaim = products.find((p) => p.id === selectedProductIdForClaim);

  const handleSelectProduct = (prod: ProductItem) => {
    setSelectedProductIdForClaim(prod.id);
  };

  const handleInspectProduct = (productId: string, tab: "specs" | "warranty" = "specs") => {
    setFocusedProductRequest({ productId, tab, nonce: Date.now() });
    setCurrentView("products");
  };

  const handleProductCreated = (prod: ProductItem) => {
    refreshState();
    setSelectedProductIdForClaim(prod.id);
  };

  const handleToggleDemoMode = (active: boolean) => {
    setSelectedProductIdForClaim(undefined);
    setDemoMode(active);
    setIsDemoMode(active);
    refreshState();
  };

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[#F7F7F5] text-[#0B132B] font-sans">
      {/* Desktop Sidebar */}
      <Sidebar
        currentView={currentView}
        onNavigate={setCurrentView}
        unreadCount={unreadNotificationsCount}
        user={user}
        onOpenAuth={() => setIsAuthOpen(true)}
      />

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        {/* Demo Mode Presentation Banner */}
        {isDemoMode && (
          <div className="bg-amber-100 border-b border-amber-300 text-amber-950 px-4 py-2 text-xs font-medium flex items-center justify-between gap-3 shrink-0 z-30">
            <div>
              <strong>Demo Mode Active:</strong> Illustrative sample records only. Sample warranty terms are not verified manufacturer policies and are isolated from private accounts.
            </div>
            <button
              type="button"
              onClick={() => handleToggleDemoMode(false)}
              className="px-3 py-1 bg-[#0B132B] text-white hover:bg-slate-800 rounded-md text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5 shrink-0"
            >
              <PowerOff className="w-3.5 h-3.5" />
              <span>Exit Demo</span>
            </button>
          </div>
        )}

        {/* Desktop Header */}
        <Header
          currentView={currentView}
          onNavigate={setCurrentView}
          unreadCount={unreadNotificationsCount}
          user={user}
          geminiReady={geminiReady}
          isDemoMode={isDemoMode}
          onToggleDemoMode={handleToggleDemoMode}
          onOpenAuth={() => setIsAuthOpen(true)}
        />

        {/* Mobile Top Navigation */}
        <MobileNav
          currentView={currentView}
          onNavigate={setCurrentView}
          unreadCount={unreadNotificationsCount}
          user={user}
          onOpenAuth={() => setIsAuthOpen(true)}
        />

        {/* Scrollable View Container */}
        <main className="flex-1 overflow-y-auto pb-20 lg:pb-8">
          {currentView === "landing" && (
            <LandingView onNavigate={setCurrentView} />
          )}

          {currentView === "dashboard" && (
            <DashboardView
              products={products}
              warranties={warranties}
              documents={documents}
              claims={claims}
              notifications={notifications}
              user={user}
              onNavigate={setCurrentView}
              onSelectProduct={handleSelectProduct}
              onInspectProduct={handleInspectProduct}
            />
          )}

          {currentView === "products" && (
            <ProductsView
              products={products}
              warranties={warranties}
              documents={documents}
              claims={claims}
              services={services}
              focusedProductRequest={focusedProductRequest}
              onNavigate={setCurrentView}
              onSelectProductForClaim={handleSelectProduct}
            />
          )}

          {currentView === "add-product" && (
            <AddProductView
              user={user}
              onNavigate={setCurrentView}
              onProductCreated={handleProductCreated}
            />
          )}

          {currentView === "extraction" && (
            <ExtractionView
              user={user}
              onNavigate={setCurrentView}
              onProductCreated={handleProductCreated}
            />
          )}

          {currentView === "claim-copilot" && (
            <ClaimCopilotView
              products={products}
              warranties={warranties}
              documents={documents}
              serviceHistory={services}
              selectedProduct={selectedProductForClaim}
              isLoadingProducts={authLoading || productsLoading}
              productsLoadError={productsSyncError}
              onRefreshProducts={refreshProductsFromCloud}
              user={user}
              onNavigate={setCurrentView}
              onClaimSaved={() => refreshState()}
            />
          )}

          {currentView === "warranty-intelligence" && (
            <WarrantyIntelView
              products={products}
              warranties={warranties}
              documents={documents}
              onNavigate={setCurrentView}
              onSelectProductForClaim={handleSelectProduct}
            />
          )}

          {currentView === "claim-history" && (
            <ClaimHistoryView
              claims={claims}
              products={products}
              warranties={warranties}
              documents={documents}
              onNavigate={setCurrentView}
              onSelectProductForClaim={handleSelectProduct}
            />
          )}

          {currentView === "service-history" && (
            <ServiceHistoryView
              services={services}
              products={products}
              onNavigate={setCurrentView}
            />
          )}

          {currentView === "notifications" && (
            <NotificationsView
              notifications={notifications}
              products={products}
              onNavigate={setCurrentView}
              onInspectProduct={handleInspectProduct}
            />
          )}

          {currentView === "settings" && (
            <SettingsView user={user} onNavigate={setCurrentView} />
          )}

          {currentView === "legal" && (
            <PrivacyDocsView onNavigate={setCurrentView} />
          )}
        </main>
      </div>

      {/* Authentication & Profile Switcher Modal */}
      <AuthModal
        isOpen={isAuthOpen}
        onClose={() => setIsAuthOpen(false)}
        currentUser={user}
        onUserUpdated={(updated) => setUser(updated)}
        onNavigate={setCurrentView}
      />
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  );
}
