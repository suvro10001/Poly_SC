import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  ConveyanceEntry,
  ConveyanceJourneyLeg,
  ConveyanceStatus,
  DailyAllowanceType,
  DesignationAllowanceSetting,
  Salesperson,
  BranchLocation,
  CompanyDetails,
  AuthUser
} from '../types';
import { convertToTakaWords } from '../utils/numberToWords';
import { isSuperAdminOrAgm, isInCharge, isAnyAdmin, cleanBranchName, filterConveyancesForUser } from '../utils/branchAccess';
import { getDesignationAllowanceSettings, DEFAULT_DESIGNATION_ALLOWANCES } from '../utils/allowanceSettings';
import { recordDeletedEntityId, getGlobalDeletedIds } from '../utils/deletedTracker';
import { parseDateToISO, formatDateDDMMYY } from '../utils/dateUtils';
import { DateInputWithPicker } from './DateInputWithPicker';
import {
  Car,
  Calendar,
  User,
  Building2,
  Plus,
  Trash2,
  CheckCircle2,
  Clock,
  XCircle,
  FileText,
  Printer,
  ChevronDown,
  ChevronRight,
  RotateCcw,
  Search,
  Check,
  Utensils,
  Hotel,
  ArrowRight,
  ArrowLeft,
  X,
  AlertCircle,
  ShieldCheck,
  BadgeCheck,
  Lock,
  Coffee,
  Moon
} from 'lucide-react';

interface ConveyanceManagerProps {
  conveyances?: ConveyanceEntry[];
  setConveyances?: React.Dispatch<React.SetStateAction<ConveyanceEntry[]>>;
  salespersons?: Salesperson[];
  allSalespersons?: Salesperson[];
  branches?: BranchLocation[];
  allBranches?: BranchLocation[];
  company?: CompanyDetails;
  currentUser?: AuthUser | null;
  initialMode?: 'entry' | 'history' | 'approval';
  onSyncCloud?: (dataSlice?: any, immediate?: boolean, options?: any) => void;
  onBack?: () => void;
  onClose?: () => void;
}

export const STANDARD_DAILY_ALLOWANCE_RATES: Record<DailyAllowanceType, number> = {
  None: 0,
  Breakfast: 50,
  Lunch: 120,
  Dinner: 120,
  'Breakfast & Lunch': 170,
  'Lunch & Dinner': 240,
  'Full Day': 300
};

export const TRANSPORT_MODES = [
  'Bus',
  'Rickshaw',
  'CNG',
  'Auto',
  'Easy Bike',
  'Motorcycle',
  'Bike',
  'Train',
  'Leguna',
  'Tempo',
  'Car',
  'Taxi',
  'Walking',
  'Local'
];

export function isConveyanceLockedByApproval(entry: ConveyanceEntry | null | undefined): boolean {
  if (!entry) return false;
  return (
    entry.status === 'approved' ||
    Boolean(entry.inChargeApprovedBy) ||
    Boolean(entry.adminApprovedBy)
  );
}

export const ConveyanceManager: React.FC<ConveyanceManagerProps> = ({
  conveyances: propsConveyances = [],
  setConveyances: propsSetConveyances,
  salespersons = [],
  allSalespersons = [],
  branches = [],
  allBranches = [],
  company,
  currentUser,
  initialMode = 'entry',
  onSyncCloud,
  onBack,
  onClose
}) => {
  const effectiveBranches = allBranches.length > 0 ? allBranches : branches;
  const effectiveSalespersons = allSalespersons.length > 0 ? allSalespersons : salespersons;

  const isSuperAdmin = isSuperAdminOrAgm(currentUser);
  const isAdmin = isAnyAdmin(currentUser);
  const isAdminUser = isSuperAdmin || isAdmin;
  const isUserInCharge = !isAdminUser && isInCharge(currentUser, effectiveSalespersons, effectiveBranches);

  // Conveyance List State
  const [conveyances, setConveyances] = useState<ConveyanceEntry[]>(() => {
    if (propsConveyances && propsConveyances.length > 0) return propsConveyances;
    try {
      const saved = localStorage.getItem('polycables_conveyances');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return [];
  });

  useEffect(() => {
    if (Array.isArray(propsConveyances)) {
      setConveyances(propsConveyances);
    }
  }, [propsConveyances]);

  // Active SubTab: 'create' | 'list'
  const [activeSubTab, setActiveSubTab] = useState<'create' | 'list'>(() => {
    return initialMode === 'history' || initialMode === 'approval' ? 'list' : 'create';
  });

  useEffect(() => {
    setActiveSubTab(initialMode === 'history' || initialMode === 'approval' ? 'list' : 'create');
  }, [initialMode]);

  // User's default branch & salesperson
  const userBranchId = isAdminUser ? 'ALL' : (currentUser?.branchId || effectiveBranches[0]?.id || 'branch-1');
  const userBranchName = currentUser?.branchName || effectiveBranches[0]?.name || 'Madhupur Sales Center';

  const defaultSalesperson = useMemo(() => {
    if (currentUser?.id || currentUser?.name) {
      const found = effectiveSalespersons.find(
        (s) =>
          (currentUser.id && s.id === currentUser.id) ||
          ((currentUser as any).code && s.code === (currentUser as any).code) ||
          ((currentUser as any).salespersonCode && s.code === (currentUser as any).salespersonCode) ||
          (currentUser.name && s.name.trim().toLowerCase() === currentUser.name.trim().toLowerCase())
      );
      if (found) return found;
    }
    return (isAdminUser ? effectiveSalespersons[0] : salespersons[0]) || effectiveSalespersons[0] || null;
  }, [currentUser, effectiveSalespersons, salespersons, isAdminUser]);

  // Live Designation-Wise Allowance Settings from Lunch & Hotel Bill Setting
  const [allowanceSettings, setAllowanceSettings] = useState<DesignationAllowanceSetting[]>(() =>
    getDesignationAllowanceSettings()
  );

  useEffect(() => {
    const refreshAllowanceSettings = () => {
      setAllowanceSettings(getDesignationAllowanceSettings());
    };
    refreshAllowanceSettings();
    window.addEventListener('polycables_allowance_settings_updated', refreshAllowanceSettings);
    window.addEventListener('storage', refreshAllowanceSettings);
    window.addEventListener('focus', refreshAllowanceSettings);
    return () => {
      window.removeEventListener('polycables_allowance_settings_updated', refreshAllowanceSettings);
      window.removeEventListener('storage', refreshAllowanceSettings);
      window.removeEventListener('focus', refreshAllowanceSettings);
    };
  }, [activeSubTab, initialMode]);

  const resolveDesignationAllowanceForSalesperson = (
    sp?: Salesperson | null,
    fallbackDesignation?: string
  ): { setting: DesignationAllowanceSetting; designationLabel: string } => {
    const list = allowanceSettings && allowanceSettings.length > 0 ? allowanceSettings : DEFAULT_DESIGNATION_ALLOWANCES;
    const desigRaw = String(sp?.designation || fallbackDesignation || '').trim();
    const roleRaw = String(sp?.role || (!sp ? currentUser?.role || '' : '')).trim();
    const designationLabel = desigRaw || roleRaw || 'Staff';

    const matchByCandidate = (candidate: string): DesignationAllowanceSetting | undefined => {
      const norm = candidate.trim().toLowerCase();
      if (!norm) return undefined;
      const exact = list.find((a) => a.designation.trim().toLowerCase() === norm);
      if (exact) return exact;

      const partials = list.filter((a) => {
        const aNorm = a.designation.trim().toLowerCase();
        return aNorm.includes(norm) || norm.includes(aNorm);
      });
      if (partials.length > 0) {
        partials.sort((a, b) => b.designation.length - a.designation.length);
        return partials[0];
      }
      return undefined;
    };

    const directMatch = matchByCandidate(desigRaw) || matchByCandidate(roleRaw);
    if (directMatch) {
      return { setting: directMatch, designationLabel };
    }

    const combined = `${desigRaw} ${roleRaw} ${sp?.isInCharge ? 'in-charge' : ''}`.trim().toLowerCase();
    if (combined.includes('senior') || /\bsr\.?\b/.test(combined)) {
      const srMatch = list.find((a) => a.designation.toLowerCase().includes('senior') || a.id === 'desig-sr-marketing');
      if (srMatch) return { setting: srMatch, designationLabel };
    }
    if (combined.includes('in-charge') || combined.includes('incharge')) {
      const icMatch = list.find((a) => a.designation.toLowerCase().includes('in-charge') || a.id === 'desig-incharge');
      if (icMatch) return { setting: icMatch, designationLabel };
    }
    if (combined.includes('area manager') || combined.includes('regional') || combined.includes('agm') || combined.includes('admin')) {
      const mgrMatch = list.find(
        (a) =>
          a.designation.toLowerCase().includes('area manager') ||
          a.designation.toLowerCase().includes('admin') ||
          a.id === 'desig-area-manager'
      );
      if (mgrMatch) return { setting: mgrMatch, designationLabel };
    }
    if (combined.includes('manager')) {
      const mgrMatch = list.find(
        (a) => a.designation.toLowerCase().includes('manager') || a.id === 'desig-area-manager' || a.id === 'desig-incharge'
      );
      if (mgrMatch) return { setting: mgrMatch, designationLabel };
    }
    if (
      combined.includes('marketing') ||
      combined.includes('officer') ||
      combined.includes('representative') ||
      combined.includes('executive') ||
      combined.includes('sales')
    ) {
      const mktMatch = list.find((a) => a.designation.toLowerCase().includes('marketing') || a.id === 'desig-marketing');
      if (mktMatch) return { setting: mktMatch, designationLabel };
    }
    if (combined.includes('delivery') || combined.includes('driver') || combined.includes('assistant')) {
      const drvMatch = list.find((a) => a.designation.toLowerCase().includes('delivery') || a.id === 'desig-delivery');
      if (drvMatch) return { setting: drvMatch, designationLabel };
    }

    return { setting: list[0] || DEFAULT_DESIGNATION_ALLOWANCES[0], designationLabel };
  };

  const computeMealBreakdownForType = (
    type: DailyAllowanceType,
    rateSetting: DesignationAllowanceSetting
  ): { breakfast: number; lunch: number; dinner: number; total: number } => {
    const bf = Math.max(0, Number(rateSetting.breakfast) || 0);
    const lc = Math.max(0, Number(rateSetting.lunch) || 0);
    const dn = Math.max(0, Number(rateSetting.dinner) || 0);
    const fullDayTotal = Number(rateSetting.meal1Day) > 0 ? Number(rateSetting.meal1Day) : bf + lc + dn;

    switch (type) {
      case 'None':
        return { breakfast: 0, lunch: 0, dinner: 0, total: 0 };
      case 'Breakfast':
        return { breakfast: bf, lunch: 0, dinner: 0, total: bf };
      case 'Lunch':
        return { breakfast: 0, lunch: lc, dinner: 0, total: lc };
      case 'Dinner':
        return { breakfast: 0, lunch: 0, dinner: dn, total: dn };
      case 'Breakfast & Lunch':
        return { breakfast: bf, lunch: lc, dinner: 0, total: bf + lc };
      case 'Lunch & Dinner':
        return { breakfast: 0, lunch: lc, dinner: dn, total: lc + dn };
      case 'Full Day': {
        if (bf + lc + dn === fullDayTotal || bf + lc + dn === 0) {
          return { breakfast: bf, lunch: lc, dinner: dn, total: fullDayTotal };
        }
        return { breakfast: bf, lunch: lc, dinner: dn, total: fullDayTotal };
      }
      default:
        return { breakfast: 0, lunch: lc, dinner: 0, total: lc };
    }
  };

  const scaleBreakdownToAmount = (
    base: { breakfast: number; lunch: number; dinner: number; total: number },
    actualAmount: number
  ): { breakfast: number; lunch: number; dinner: number } => {
    const target = Math.max(0, Number(actualAmount) || 0);
    if (target === 0) return { breakfast: 0, lunch: 0, dinner: 0 };
    if (base.total === target) return { breakfast: base.breakfast, lunch: base.lunch, dinner: base.dinner };

    const activeMeals = (['breakfast', 'lunch', 'dinner'] as const).filter((k) => base[k] > 0);
    if (activeMeals.length === 0) {
      return { breakfast: 0, lunch: target, dinner: 0 };
    }
    if (activeMeals.length === 1) {
      const k = activeMeals[0];
      return {
        breakfast: k === 'breakfast' ? target : 0,
        lunch: k === 'lunch' ? target : 0,
        dinner: k === 'dinner' ? target : 0
      };
    }

    const sumBase = activeMeals.reduce((acc, k) => acc + base[k], 0);
    if (sumBase <= 0) return { breakfast: 0, lunch: target, dinner: 0 };
    const result = { breakfast: 0, lunch: 0, dinner: 0 };
    let running = 0;
    activeMeals.forEach((k, idx) => {
      if (idx === activeMeals.length - 1) {
        result[k] = Math.max(0, target - running);
      } else {
        const share = Math.round((base[k] / sumBase) * target);
        result[k] = share;
        running += share;
      }
    });
    return result;
  };

  // Normalize Sales Center core key to prevent duplicate center groups
  const normalizeBranchCoreKey = (val?: string | null): string => {
    const cleaned = cleanBranchName(String(val || ''))
      .replace(/\s+/g, ' ')
      .replace(/^(?:branch|sales\s*cent(?:er|re)|showroom|store|outlet|depot|office|zone|sc)\s*[:\-–—.]+\s*/i, '')
      .replace(/\((?:sales\s*cent(?:er|re)|showroom|branch|store|outlet|sc|main)\)/gi, ' ')
      .trim();
    const core = cleaned
      .replace(/\b(sales\s*cent(?:er|re)|showroom|branch|store|outlet|depot|office|cent(?:er|re)|sc)\b/gi, '')
      .replace(/[^a-z0-9\s]/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
    return core || cleaned.toLowerCase();
  };

  const normalizeConveyanceBranchId = (val?: string | null): string => {
    const low = String(val || '').trim().toLowerCase();
    return low === 'branch-main' ? 'branch-1' : low;
  };

  const resolveSalespersonBranchOption = (
    sp?: Salesperson | null
  ): { branchId: string; branchName: string; isLocked: boolean } => {
    if (!sp) {
      return {
        branchId: isAdminUser ? 'ALL' : userBranchId,
        branchName: isAdminUser ? 'All Sales Centers' : userBranchName,
        isLocked: !isAdminUser
      };
    }
    const spBranchId = normalizeConveyanceBranchId(sp.branchId);
    const spBranchName = cleanBranchName(sp.branchName || '');
    const hasSpBranchId = Boolean(spBranchId && spBranchId !== 'all');
    const hasSpBranchName = Boolean(
      spBranchName && !/^all(\s+sales|\s+assigned)?(\s+cent|$)/i.test(spBranchName)
    );

    if (hasSpBranchId || hasSpBranchName) {
      const spNameCore = hasSpBranchName ? normalizeBranchCoreKey(spBranchName) : '';
      const matched = effectiveBranches.find(
        (b) =>
          (hasSpBranchId && normalizeConveyanceBranchId(b.id) === spBranchId) ||
          (spNameCore && normalizeBranchCoreKey(b.name) === spNameCore) ||
          (hasSpBranchName && cleanBranchName(b.name).toLowerCase() === spBranchName.toLowerCase())
      );
      if (matched) {
        return {
          branchId: matched.id,
          branchName: cleanBranchName(matched.name) || matched.name,
          isLocked: true
        };
      }
      return {
        branchId: sp.branchId && sp.branchId.toLowerCase() !== 'all' ? sp.branchId : spBranchName,
        branchName: spBranchName || 'Sales Center',
        isLocked: true
      };
    }

    return {
      branchId: isAdminUser ? 'ALL' : userBranchId,
      branchName: isAdminUser ? 'All Sales Centers' : userBranchName,
      isLocked: !isAdminUser
    };
  };

  // Form State for New / Edit Conveyance Voucher
  const [editingId, setEditingId] = useState<string | null>(null);
  const [voucherDate, setVoucherDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [selectedSalespersonId, setSelectedSalespersonId] = useState<string>(defaultSalesperson?.id || '');
  const [selectedBranchId, setSelectedBranchId] = useState<string>(() => {
    const initialBranch = resolveSalespersonBranchOption(defaultSalesperson);
    return initialBranch.branchId;
  });

  const selectedSalesperson = useMemo(() => {
    return (
      effectiveSalespersons.find((s) => s.id === selectedSalespersonId) ||
      defaultSalesperson ||
      null
    );
  }, [effectiveSalespersons, selectedSalespersonId, defaultSalesperson]);

  const resolvedSpBranch = useMemo(
    () => resolveSalespersonBranchOption(selectedSalesperson),
    [selectedSalesperson, effectiveBranches, isAdminUser, userBranchId, userBranchName]
  );

  const selectedSpAllowanceInfo = useMemo(
    () => resolveDesignationAllowanceForSalesperson(selectedSalesperson),
    [selectedSalesperson, allowanceSettings, currentUser]
  );
  const selectedAllowanceRates = selectedSpAllowanceInfo.setting;

  useEffect(() => {
    if (!selectedSalespersonId && defaultSalesperson?.id) {
      setSelectedSalespersonId(defaultSalesperson.id);
    }
  }, [defaultSalesperson?.id, selectedSalespersonId]);

  useEffect(() => {
    if (isAdminUser) {
      setFilterBranchId('ALL');
    }
  }, [isAdminUser]);

  // Automatically sync and lock Sales Center whenever the selected Sales Officer / User changes
  useEffect(() => {
    if (selectedSalesperson && resolvedSpBranch.branchId) {
      setSelectedBranchId(resolvedSpBranch.branchId);
    } else if (!isAdminUser && currentUser?.branchId) {
      setSelectedBranchId(currentUser.branchId);
    }
  }, [selectedSalesperson?.id, resolvedSpBranch.branchId, isAdminUser, currentUser?.branchId]);

  // Journey Legs (Initialized with exactly 1 line at start)
  const [journeyRows, setJourneyRows] = useState<ConveyanceJourneyLeg[]>([
    { id: 'leg-1', from: '', to: '', by: 'Bus', taka: 0, ps: '' }
  ]);

  // Food / Daily Allowance
  const [dailyAllowanceType, setDailyAllowanceType] = useState<DailyAllowanceType>('Lunch');
  const [dailyAllowanceAmount, setDailyAllowanceAmount] = useState<number>(() => {
    const initialSp = defaultSalesperson;
    const initRates = resolveDesignationAllowanceForSalesperson(initialSp).setting;
    return computeMealBreakdownForType('Lunch', initRates).total;
  });
  const [isDailyAllowanceCustom, setIsDailyAllowanceCustom] = useState<boolean>(false);

  // Auto-resolve Breakfast, Lunch, Dinner DA amount when officer, designation rates, or allowance type changes
  useEffect(() => {
    if (!isDailyAllowanceCustom) {
      const nextTotal = computeMealBreakdownForType(dailyAllowanceType, selectedAllowanceRates).total;
      setDailyAllowanceAmount(nextTotal);
    }
  }, [dailyAllowanceType, selectedAllowanceRates, isDailyAllowanceCustom]);

  const activeFormMealBreakdown = useMemo(() => {
    const base = computeMealBreakdownForType(dailyAllowanceType, selectedAllowanceRates);
    return scaleBreakdownToAmount(base, dailyAllowanceAmount);
  }, [dailyAllowanceType, selectedAllowanceRates, dailyAllowanceAmount]);

  // Hotel Bill
  const [hasHotelBill, setHasHotelBill] = useState<boolean>(false);
  const [hotelName, setHotelName] = useState<string>('');
  const [hotelReceiptNo, setHotelReceiptNo] = useState<string>('');
  const [hotelAmount, setHotelAmount] = useState<number>(0);
  const [remarks, setRemarks] = useState<string>('');

  // Notification State
  const [notification, setNotification] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const showNotify = (type: 'success' | 'error', text: string) => {
    setNotification({ type, text });
    setTimeout(() => setNotification(null), 3500);
  };

  // Directory Filters & Expanded User State
  const [filterStartDate, setFilterStartDate] = useState<string>('');
  const [filterEndDate, setFilterEndDate] = useState<string>('');
  const [filterBranchId, setFilterBranchId] = useState<string>('ALL');
  const [filterStatus, setFilterStatus] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [expandedUserIds, setExpandedUserIds] = useState<Set<string>>(new Set());
  const [expandedBranchKeys, setExpandedBranchKeys] = useState<Set<string>>(new Set());
  const [expandedCenterUserKeys, setExpandedCenterUserKeys] = useState<Set<string>>(new Set());
  const [rejectModalTarget, setRejectModalTarget] = useState<{
    vouchers: ConveyanceEntry[];
    title: string;
  } | null>(null);
  const [rejectReason, setRejectReason] = useState<string>('');

  // Modal State for Level 3: Single-day Detailed Slip Preview
  const [previewVoucher, setPreviewVoucher] = useState<ConveyanceEntry | null>(null);

  // Synchronize Daily Allowance Amount when Type Changes
  const handleDailyAllowanceChange = (type: DailyAllowanceType) => {
    setDailyAllowanceType(type);
    setIsDailyAllowanceCustom(false);
    setDailyAllowanceAmount(computeMealBreakdownForType(type, selectedAllowanceRates).total);
  };

  // Auto-fill Leg 1 'From' with starting location when user types
  const startingPoint = journeyRows[0]?.from?.trim().toLowerCase() || '';

  // Handle Journey Row Updates & Auto-Add Next Leg
  const handleJourneyLegChange = (
    index: number,
    field: keyof ConveyanceJourneyLeg,
    value: any
  ) => {
    setJourneyRows((prev) => {
      const updated = [...prev];
      const targetRow = { ...updated[index], [field]: value };
      updated[index] = targetRow;

      // Auto-add next leg if 'to' is filled and this is the last leg,
      // UNLESS the destination matches the original starting point (round-trip complete)
      if (field === 'to') {
        const dest = String(value).trim();
        const start = updated[0]?.from?.trim();
        const isReturnToStart = start && dest && dest.toLowerCase() === start.toLowerCase();

        if (dest && index === updated.length - 1 && !isReturnToStart) {
          updated.push({
            id: `leg-${Date.now()}-${updated.length + 1}`,
            from: dest, // Next leg starts from current destination
            to: '',
            by: targetRow.by || 'Bus',
            taka: 0,
            ps: ''
          });
        }
      }

      return updated;
    });
  };

  // Add Manual Leg
  const handleAddLeg = () => {
    const last = journeyRows[journeyRows.length - 1];
    setJourneyRows((prev) => [
      ...prev,
      {
        id: `leg-${Date.now()}-${prev.length + 1}`,
        from: last?.to || '',
        to: '',
        by: last?.by || 'Bus',
        taka: 0,
        ps: ''
      }
    ]);
  };

  // Remove Leg (keeping at least 1)
  const handleRemoveLeg = (index: number) => {
    if (journeyRows.length <= 1) {
      setJourneyRows([{ id: 'leg-1', from: '', to: '', by: 'Bus', taka: 0, ps: '' }]);
      return;
    }
    setJourneyRows((prev) => prev.filter((_, i) => i !== index));
  };

  // Travel Fare Total
  const totalTravelFare = useMemo(() => {
    return journeyRows.reduce((acc, row) => acc + (Number(row.taka) || 0), 0);
  }, [journeyRows]);

  // Grand Total Conveyance
  const grandTotalAmount = useMemo(() => {
    const da = Number(dailyAllowanceAmount) || 0;
    const hotel = hasHotelBill ? Number(hotelAmount) || 0 : 0;
    return totalTravelFare + da + hotel;
  }, [totalTravelFare, dailyAllowanceAmount, hasHotelBill, hotelAmount]);

  // Check if journey returns to starting point
  const isReturnedToStart = useMemo(() => {
    if (journeyRows.length <= 1) return false;
    const start = journeyRows[0]?.from?.trim().toLowerCase();
    const lastTo = journeyRows[journeyRows.length - 1]?.to?.trim().toLowerCase();
    return Boolean(start && lastTo && start === lastTo);
  }, [journeyRows]);

  // Reset Form
  const handleResetForm = () => {
    setEditingId(null);
    setVoucherDate(new Date().toISOString().slice(0, 10));
    setJourneyRows([{ id: 'leg-1', from: '', to: '', by: 'Bus', taka: 0, ps: '' }]);
    setDailyAllowanceType('Lunch');
    setIsDailyAllowanceCustom(false);
    setDailyAllowanceAmount(computeMealBreakdownForType('Lunch', selectedAllowanceRates).total);
    if (selectedSalesperson && resolvedSpBranch.branchId) {
      setSelectedBranchId(resolvedSpBranch.branchId);
    }
    setHasHotelBill(false);
    setHotelName('');
    setHotelReceiptNo('');
    setHotelAmount(0);
    setRemarks('');
  };

  // Save / Submit Conveyance Voucher
  const handleSubmitConveyance = (e: React.FormEvent) => {
    e.preventDefault();

    const selectedSp = effectiveSalespersons.find((s) => s.id === selectedSalespersonId) || defaultSalesperson;
    const spBranchOpt = resolveSalespersonBranchOption(selectedSp);
    const spAssignedBr =
      spBranchOpt.branchId && spBranchOpt.branchId.toLowerCase() !== 'all'
        ? effectiveBranches.find((b) => normalizeConveyanceBranchId(b.id) === normalizeConveyanceBranchId(spBranchOpt.branchId))
        : undefined;
    const selectedBr =
      spAssignedBr ||
      (selectedBranchId === 'ALL'
        ? (userBranchId !== 'ALL' ? effectiveBranches.find((b) => b.id === userBranchId) : undefined)
        : effectiveBranches.find((b) => b.id === selectedBranchId));

    const validRows = journeyRows.filter((r) => r.from.trim() || r.to.trim() || Number(r.taka) > 0);
    if (validRows.length === 0 && grandTotalAmount === 0) {
      showNotify('error', 'Please enter at least one journey leg or allowance amount.');
      return;
    }

    // Determine initial status based on user hierarchy:
    // Regular user -> pending_incharge
    // In-Charge -> pending_admin
    // Super Admin -> approved
    let initialStatus: ConveyanceStatus = 'pending_incharge';
    if (isSuperAdmin) {
      initialStatus = 'approved';
    } else if (isUserInCharge) {
      initialStatus = 'pending_admin';
    }

    const todayVouchers = conveyances.filter((c) => c.date === voucherDate);
    const voucherNo = editingId
      ? conveyances.find((c) => c.id === editingId)?.voucherNo || `CV-${Date.now()}`
      : `CV-${voucherDate.replace(/-/g, '').slice(2)}-${String(todayVouchers.length + 1).padStart(3, '0')}`;

    const resolvedVoucherBranchId =
      selectedBr?.id ||
      (spBranchOpt.branchId && spBranchOpt.branchId.toLowerCase() !== 'all' ? spBranchOpt.branchId : '') ||
      (selectedSp?.branchId && selectedSp.branchId.toLowerCase() !== 'all' ? selectedSp.branchId : '') ||
      (userBranchId !== 'ALL' ? userBranchId : effectiveBranches[0]?.id || 'branch-1');
    const resolvedVoucherBranchName =
      selectedBr?.name ||
      (spBranchOpt.branchName && !/^all\b/i.test(cleanBranchName(spBranchOpt.branchName)) ? spBranchOpt.branchName : '') ||
      (selectedSp?.branchName && !/^all\b/i.test(cleanBranchName(selectedSp.branchName)) ? selectedSp.branchName : '') ||
      (!/^all\b/i.test(cleanBranchName(userBranchName)) ? userBranchName : effectiveBranches[0]?.name || 'Head Office');

    const spAllowanceMeta = resolveDesignationAllowanceForSalesperson(selectedSp);
    const mealBreakdown = scaleBreakdownToAmount(
      computeMealBreakdownForType(dailyAllowanceType, spAllowanceMeta.setting),
      Number(dailyAllowanceAmount) || 0
    );

    const newVoucher: ConveyanceEntry = {
      id: editingId || `conv-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      voucherNo,
      date: voucherDate,
      salespersonId: selectedSp?.id || 'unknown-sp',
      salespersonName: selectedSp?.name || currentUser?.name || 'Sales Officer',
      salesmanCode: selectedSp?.code || '',
      officerDesignation: spAllowanceMeta.designationLabel,
      branchId: resolvedVoucherBranchId,
      branchName: resolvedVoucherBranchName,
      fromLocation: journeyRows[0]?.from || '',
      toLocation: journeyRows[journeyRows.length - 1]?.to || '',
      transportMode: journeyRows[0]?.by || 'Bus',
      conveyanceAmount: totalTravelFare,
      journeyRows: validRows.length > 0 ? validRows : journeyRows,
      dailyAllowanceType,
      dailyAllowanceAmount: Number(dailyAllowanceAmount) || 0,
      breakfastAmount: mealBreakdown.breakfast,
      lunchAmount: mealBreakdown.lunch,
      dinnerAmount: mealBreakdown.dinner,
      hasHotelBill,
      hotelName: hasHotelBill ? hotelName : '',
      hotelAmount: hasHotelBill ? Number(hotelAmount) || 0 : 0,
      totalAmount: grandTotalAmount,
      remarks: remarks.trim() + (hasHotelBill && hotelReceiptNo ? ` (Hotel Receipt: ${hotelReceiptNo})` : ''),
      status: editingId ? conveyances.find((c) => c.id === editingId)?.status || initialStatus : initialStatus,
      createdAt: editingId ? (conveyances.find((c) => c.id === editingId)?.createdAt || new Date().toISOString()) : new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    const updated = editingId
      ? conveyances.map((c) => (c.id === editingId ? newVoucher : c))
      : [newVoucher, ...conveyances];

    setConveyances(updated);
    propsSetConveyances?.(updated);
    try {
      localStorage.setItem('polycables_conveyances', JSON.stringify(updated));
    } catch {}
    onSyncCloud?.({ conveyances: updated }, true);

    showNotify(
      'success',
      editingId
        ? `✓ Voucher ${voucherNo} updated successfully.`
        : `✓ Conveyance Voucher ${voucherNo} submitted (${
            initialStatus === 'pending_incharge'
              ? 'Submitted to In-Charge for review'
              : initialStatus === 'pending_admin'
              ? 'Forwarded to Admin for approval'
              : 'Approved'
          })!`
    );

    handleResetForm();
    setActiveSubTab('list');
  };

  // Edit Voucher
  const handleEditVoucher = (v: ConveyanceEntry) => {
    setEditingId(v.id);
    setVoucherDate(v.date);
    setSelectedSalespersonId(v.salespersonId);
    const spMatch = resolveConveyanceSalesperson(v);
    const spBranchOpt = resolveSalespersonBranchOption(spMatch);
    setSelectedBranchId(spBranchOpt.isLocked ? spBranchOpt.branchId : (v.branchId || userBranchId));
    setJourneyRows(
      v.journeyRows && v.journeyRows.length > 0
        ? v.journeyRows
        : [{ id: 'leg-1', from: v.fromLocation || '', to: v.toLocation || '', by: v.transportMode || 'Bus', taka: v.conveyanceAmount || 0 }]
    );
    const nextType = v.dailyAllowanceType || 'Lunch';
    setDailyAllowanceType(nextType);
    const expectedTotal = computeMealBreakdownForType(
      nextType,
      resolveDesignationAllowanceForSalesperson(spMatch, v.officerDesignation).setting
    ).total;
    const savedDa = Number(v.dailyAllowanceAmount) || 0;
    setIsDailyAllowanceCustom(savedDa !== expectedTotal);
    setDailyAllowanceAmount(savedDa);
    setHasHotelBill(Boolean(v.hasHotelBill));
    setHotelName(v.hotelName || '');
    setHotelAmount(v.hotelAmount || 0);
    setRemarks(v.remarks || '');
    setActiveSubTab('create');
  };

  // Single Voucher Approval (In-Charge first, then Admin)
  const handleApproveSingle = (v: ConveyanceEntry) => {
    let newStatus: ConveyanceStatus = v.status;
    let notifyMsg = '';

    if (v.status === 'pending_incharge' && isUserInCharge) {
      newStatus = 'pending_admin';
      notifyMsg = `✓ In-Charge approved voucher ${v.voucherNo || v.id}. Forwarded to Admin.`;
    } else if (v.status === 'pending_admin' && isAdminUser) {
      newStatus = 'approved';
      notifyMsg = `✓ Final Admin approved voucher ${v.voucherNo || v.id}!`;
    } else {
      showNotify('error', 'In-Charge approval is required before Admin approval.');
      return;
    }

    const updated = conveyances.map((c) =>
      c.id === v.id
        ? {
            ...c,
            status: newStatus,
            inChargeApprovedBy:
              newStatus === 'pending_admin' || newStatus === 'approved'
                ? c.inChargeApprovedBy || currentUser?.name || 'In-Charge'
                : c.inChargeApprovedBy,
            inChargeApprovedAt:
              newStatus === 'pending_admin' || newStatus === 'approved'
                ? c.inChargeApprovedAt || new Date().toISOString()
                : c.inChargeApprovedAt,
            adminApprovedBy:
              newStatus === 'approved' ? currentUser?.name || 'Admin' : c.adminApprovedBy,
            adminApprovedAt:
              newStatus === 'approved' ? new Date().toISOString() : c.adminApprovedAt,
            updatedAt: new Date().toISOString()
          }
        : c
    );

    setConveyances(updated);
    propsSetConveyances?.(updated);
    try {
      localStorage.setItem('polycables_conveyances', JSON.stringify(updated));
    } catch {}
    onSyncCloud?.({ conveyances: updated }, true);

    if (previewVoucher && previewVoucher.id === v.id) {
      setPreviewVoucher({ ...previewVoucher, status: newStatus });
    }
    showNotify('success', notifyMsg);
  };

  // Single Voucher Rejection (opens modal)
  const handleRejectSingle = (v: ConveyanceEntry) => {
    setRejectReason('');
    setRejectModalTarget({
      vouchers: [v],
      title: `Voucher ${v.voucherNo || v.id} (${v.salespersonName})`
    });
  };

  // Batch Rejection for Officer or Sales Center (opens modal)
  const handleRejectBatch = (vouchers: ConveyanceEntry[], title: string) => {
    const actionable = vouchers.filter((v) => v.status !== 'approved' && v.status !== 'rejected');
    if (actionable.length === 0) {
      showNotify('error', `No pending vouchers to reject for ${title}.`);
      return;
    }
    setRejectReason('');
    setRejectModalTarget({ vouchers: actionable, title });
  };

  const handleConfirmReject = () => {
    if (!rejectModalTarget || rejectModalTarget.vouchers.length === 0) return;
    const idSet = new Set(rejectModalTarget.vouchers.map((v) => v.id));
    const reasonText = rejectReason.trim() || 'Rejected by Approver';
    const rejector = currentUser?.name || currentUser?.username || 'Approver';
    const nowIso = new Date().toISOString();

    const updated = conveyances.map((c) =>
      idSet.has(c.id) && c.status !== 'approved' && c.status !== 'rejected'
        ? {
            ...c,
            status: 'rejected' as ConveyanceStatus,
            rejectedBy: rejector,
            rejectedAt: nowIso,
            rejectionReason: reasonText,
            updatedAt: nowIso
          }
        : c
    );

    setConveyances(updated);
    propsSetConveyances?.(updated);
    try {
      localStorage.setItem('polycables_conveyances', JSON.stringify(updated));
    } catch {}
    onSyncCloud?.({ conveyances: updated }, true);

    if (previewVoucher && idSet.has(previewVoucher.id)) {
      setPreviewVoucher({ ...previewVoucher, status: 'rejected' });
    }
    showNotify(
      'success',
      rejectModalTarget.vouchers.length === 1
        ? `✓ Voucher ${rejectModalTarget.vouchers[0].voucherNo || rejectModalTarget.vouchers[0].id} marked as Rejected.`
        : `✓ Rejected ${rejectModalTarget.vouchers.length} voucher(s) for ${rejectModalTarget.title}.`
    );
    setRejectModalTarget(null);
    setRejectReason('');
  };

  // Match conveyance entry to its canonical Salesperson / Marketing Person record in strict priority order
  const resolveConveyanceSalesperson = (c: ConveyanceEntry): Salesperson | undefined => {
    const cId = (c.salespersonId || '').trim();
    const cCode = (c.salesmanCode || '').trim().toLowerCase();
    const cName = (c.salespersonName || '').trim().toLowerCase().replace(/\s+/g, ' ');
    return (
      (cId ? effectiveSalespersons.find((s) => s.id === cId) : undefined) ||
      (cCode ? effectiveSalespersons.find((s) => (s.code || '').trim().toLowerCase() === cCode) : undefined) ||
      (cName
        ? effectiveSalespersons.find((s) => (s.name || '').trim().toLowerCase().replace(/\s+/g, ' ') === cName)
        : undefined)
    );
  };

  // Resolve standardized branch key & display name strictly from the Salesperson's assigned Sales Center
  // so no Marketing Person ever appears under another Sales Center.
  const resolveSalespersonAssignedBranch = (
    sp: Salesperson
  ): { branchKey: string; branchName: string } | null => {
    const spBranchId = normalizeConveyanceBranchId(sp.branchId);
    const spBranchName = cleanBranchName(sp.branchName || '');
    const hasSpBranchId = Boolean(spBranchId && spBranchId !== 'all');
    const hasSpBranchName = Boolean(
      spBranchName && !/^all(\s+sales|\s+assigned)?(\s+cent|$)/i.test(spBranchName)
    );
    if (!hasSpBranchId && !hasSpBranchName) return null;

    const spNameCore = hasSpBranchName ? normalizeBranchCoreKey(spBranchName) : '';
    const matched = effectiveBranches.find(
      (b) =>
        (hasSpBranchId && normalizeConveyanceBranchId(b.id) === spBranchId) ||
        (spNameCore && normalizeBranchCoreKey(b.name) === spNameCore) ||
        (hasSpBranchName && cleanBranchName(b.name).toLowerCase() === spBranchName.toLowerCase())
    );
    const branchName = cleanBranchName(matched?.name || spBranchName) || 'Head Office';
    const coreKey = normalizeBranchCoreKey(branchName);
    const branchKey = coreKey
      ? `center:${coreKey}`
      : normalizeConveyanceBranchId(matched?.id) || spBranchId || branchName.toLowerCase();
    return { branchKey, branchName };
  };

  // Resolve standardized branch key & display name for a conveyance entry,
  // strictly using the Marketing Person's own assigned Sales Center whenever assigned.
  const resolveConveyanceBranch = (c: ConveyanceEntry): { branchKey: string; branchName: string } => {
    const spMatched = resolveConveyanceSalesperson(c);
    if (spMatched) {
      const spAssigned = resolveSalespersonAssignedBranch(spMatched);
      if (spAssigned) return spAssigned;
    }

    const cBranchId = normalizeConveyanceBranchId(c.branchId);
    const cBranchName = cleanBranchName(c.branchName || '');
    const validCBranchId = cBranchId && cBranchId !== 'all' ? cBranchId : '';
    const validCBranchName =
      cBranchName && !/^all(\s+sales|\s+assigned)?(\s+cent|$)/i.test(cBranchName) ? cBranchName : '';

    const rawBranch = validCBranchName || 'Head Office';
    const rawCore = normalizeBranchCoreKey(rawBranch);

    const matched = effectiveBranches.find(
      (b) =>
        (validCBranchId && normalizeConveyanceBranchId(b.id) === validCBranchId) ||
        (rawCore && normalizeBranchCoreKey(b.name) === rawCore) ||
        (validCBranchName && cleanBranchName(b.name).toLowerCase() === validCBranchName.toLowerCase())
    );
    const branchName = cleanBranchName(matched?.name || rawBranch) || 'Head Office';
    const coreKey = normalizeBranchCoreKey(branchName);
    const branchKey = coreKey ? `center:${coreKey}` : (normalizeConveyanceBranchId(matched?.id) || validCBranchId || branchName.toLowerCase());
    return { branchKey, branchName };
  };

  // ONE-CLICK TOTAL APPROVE FOR A USER (optionally scoped to a specific Sales Center):
  const handleApproveAllForUser = (userId: string, userName: string, branchKey?: string) => {
    let approvedCount = 0;

    const updated = conveyances.map((c) => {
      if (c.salespersonId !== userId && c.salespersonName?.trim().toLowerCase() !== userName.trim().toLowerCase()) {
        return c;
      }
      if (branchKey && resolveConveyanceBranch(c).branchKey !== branchKey) {
        return c;
      }

      if (c.status === 'pending_incharge' && isUserInCharge) {
        approvedCount++;
        return {
          ...c,
          status: 'pending_admin' as ConveyanceStatus,
          inChargeApprovedBy: currentUser?.name || 'In-Charge',
          inChargeApprovedAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        };
      } else if (c.status === 'pending_admin' && isAdminUser) {
        approvedCount++;
        return {
          ...c,
          status: 'approved' as ConveyanceStatus,
          adminApprovedBy: currentUser?.name || 'Admin',
          adminApprovedAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        };
      }

      return c;
    });

    if (approvedCount === 0) {
      showNotify('error', `No eligible pending vouchers to approve for ${userName}.`);
      return;
    }

    setConveyances(updated);
    propsSetConveyances?.(updated);
    try {
      localStorage.setItem('polycables_conveyances', JSON.stringify(updated));
    } catch {}
    onSyncCloud?.({ conveyances: updated }, true);

    showNotify(
      'success',
      `✓ One-Click Total Approved: Approved all ${approvedCount} pending voucher(s) for ${userName}!`
    );
  };

  // Delete Voucher
  const handleDeleteVoucher = (v: ConveyanceEntry) => {
    recordDeletedEntityId(v.id);
    fetch('/api/sync/delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      body: JSON.stringify({ ids: [v.id], type: 'conveyance' })
    }).catch(() => {});

    const updated = conveyances.filter((c) => c.id !== v.id);
    setConveyances(updated);
    propsSetConveyances?.(updated);
    try {
      localStorage.setItem('polycables_conveyances', JSON.stringify(updated));
    } catch {}
    onSyncCloud?.({ conveyances: updated, deletedEntityIds: getGlobalDeletedIds() }, true);
    showNotify('success', `✓ Voucher ${v.voucherNo || v.id} deleted.`);
  };

  // Toggle Branch Accordion Drill-down
  const toggleBranchExpanded = (branchKey: string) => {
    setExpandedBranchKeys((prev) => {
      const next = new Set(prev);
      if (next.has(branchKey)) next.delete(branchKey);
      else next.add(branchKey);
      return next;
    });
  };

  // Toggle Officer inside Sales Center Accordion Drill-down
  const toggleCenterUserExpanded = (centerUserKey: string) => {
    setExpandedCenterUserKeys((prev) => {
      const next = new Set(prev);
      if (next.has(centerUserKey)) next.delete(centerUserKey);
      else next.add(centerUserKey);
      return next;
    });
  };

  // ONE-CLICK TOTAL APPROVE FOR A SALES CENTER:
  const handleApproveAllForBranch = (branchKey: string, branchName: string) => {
    let approvedCount = 0;

    const updated = conveyances.map((c) => {
      const resolved = resolveConveyanceBranch(c);
      if (resolved.branchKey !== branchKey && resolved.branchName.toLowerCase() !== branchName.toLowerCase()) {
        return c;
      }

      if (c.status === 'pending_incharge' && isUserInCharge) {
        approvedCount++;
        return {
          ...c,
          status: 'pending_admin' as ConveyanceStatus,
          inChargeApprovedBy: currentUser?.name || 'In-Charge',
          inChargeApprovedAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        };
      } else if (c.status === 'pending_admin' && isAdminUser) {
        approvedCount++;
        return {
          ...c,
          status: 'approved' as ConveyanceStatus,
          adminApprovedBy: currentUser?.name || 'Admin',
          adminApprovedAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        };
      }

      return c;
    });

    if (approvedCount === 0) {
      showNotify('error', `No eligible pending vouchers to approve for ${branchName}.`);
      return;
    }

    setConveyances(updated);
    propsSetConveyances?.(updated);
    try {
      localStorage.setItem('polycables_conveyances', JSON.stringify(updated));
    } catch {}
    onSyncCloud?.({ conveyances: updated }, true);

    showNotify(
      'success',
      `✓ Approved all ${approvedCount} pending voucher(s) for ${branchName}!`
    );
  };

  // Toggle User Accordion Drill-down
  const toggleUserExpanded = (userId: string) => {
    setExpandedUserIds((prev) => {
      const next = new Set(prev);
      if (next.has(userId)) next.delete(userId);
      else next.add(userId);
      return next;
    });
  };

  // Filtering Conveyances by Role & Approval Hierarchy:
  // - In-Charge sees all in branch.
  // - Admin only sees vouchers that have passed In-Charge (pending_admin or approved).
  // - If In-Charge has NOT approved, Admin does not see it!
  const filteredConveyances = useMemo(() => {
    const branchScoped = isSuperAdmin
      ? conveyances
      : filterConveyancesForUser(conveyances, currentUser, effectiveSalespersons, effectiveBranches);

    return branchScoped.filter((c) => {
      // Strict hierarchy rule: If In-Charge has NOT approved yet, NO Admin can see anything!
      if (isAdminUser) {
        const isInChargeApproved = Boolean(
          c.inChargeApprovedBy ||
          c.inChargeApprovedAt ||
          c.status === 'pending_admin' ||
          c.status === 'approved'
        );
        if (!isInChargeApproved) {
          return false;
        }
      }

      // Date filter (normalized ISO so DD.MM.YY and YYYY-MM-DD both match cleanly)
      const isoDate = parseDateToISO(c.date) || c.date;
      if (filterStartDate && isoDate < filterStartDate) return false;
      if (filterEndDate && isoDate > filterEndDate) return false;

      // Branch filter (match against salesperson's assigned Sales Center)
      if (filterBranchId !== 'ALL') {
        const selectedBr = effectiveBranches.find((b) => b.id === filterBranchId);
        const targetCore = selectedBr ? normalizeBranchCoreKey(selectedBr.name) : '';
        const resolved = resolveConveyanceBranch(c);
        const resolvedCore = normalizeBranchCoreKey(resolved.branchName);
        if (
          resolved.branchKey !== `center:${targetCore}` &&
          (!targetCore || resolvedCore !== targetCore) &&
          (c.branchId || '').toLowerCase() !== filterBranchId.toLowerCase()
        ) {
          return false;
        }
      }

      // Status filter
      if (filterStatus !== 'ALL' && c.status !== filterStatus) return false;

      // Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const str = `${c.voucherNo || ''} ${c.salespersonName} ${c.fromLocation} ${c.toLocation} ${c.branchName || ''} ${c.remarks || ''}`.toLowerCase();
        if (!str.includes(q)) return false;
      }

      return true;
    });
  }, [
    conveyances,
    currentUser,
    effectiveSalespersons,
    effectiveBranches,
    filterStartDate,
    filterEndDate,
    filterBranchId,
    filterStatus,
    searchQuery,
    isSuperAdmin,
    isAdminUser
  ]);

  const compareConveyancesDateAsc = (a: ConveyanceEntry, b: ConveyanceEntry) => {
    const isoA = parseDateToISO(a.date) || a.date || '';
    const isoB = parseDateToISO(b.date) || b.date || '';
    const cmp = isoA.localeCompare(isoB);
    if (cmp !== 0) return cmp;
    return String(a.voucherNo || a.id || '').localeCompare(String(b.voucherNo || b.id || ''));
  };

  const resolveVoucherMealBreakdown = (
    c: ConveyanceEntry
  ): { breakfast: number; lunch: number; dinner: number; designationLabel: string; setting: DesignationAllowanceSetting } => {
    const spMatched = resolveConveyanceSalesperson(c);
    const { setting, designationLabel } = resolveDesignationAllowanceForSalesperson(
      spMatched,
      c.officerDesignation
    );

    if (
      typeof c.breakfastAmount === 'number' ||
      typeof c.lunchAmount === 'number' ||
      typeof c.dinnerAmount === 'number'
    ) {
      return {
        breakfast: Number(c.breakfastAmount) || 0,
        lunch: Number(c.lunchAmount) || 0,
        dinner: Number(c.dinnerAmount) || 0,
        designationLabel,
        setting
      };
    }

    const base = computeMealBreakdownForType(c.dailyAllowanceType || 'None', setting);
    const actualAmount = Number(c.dailyAllowanceAmount) || 0;
    const scaled = scaleBreakdownToAmount(base, actualAmount);
    return {
      ...scaled,
      designationLabel,
      setting
    };
  };

  // Group Filtered Conveyances by User / Marketing Officer (Level 1 User Rollup)
  const userRollups = useMemo(() => {
    const map = new Map<
      string,
      {
        userId: string;
        userName: string;
        userCode: string;
        designation: string;
        branchName: string;
        rateSetting: DesignationAllowanceSetting;
        vouchers: ConveyanceEntry[];
        totalDays: number;
        totalTravelFare: number;
        totalBreakfast: number;
        totalLunch: number;
        totalDinner: number;
        totalDailyAllowance: number;
        totalHotelBill: number;
        grandTotal: number;
        pendingInChargeCount: number;
        pendingAdminCount: number;
        approvedCount: number;
        dateSet: Set<string>;
      }
    >();

    filteredConveyances.forEach((c) => {
      const spMatched = resolveConveyanceSalesperson(c);
      const key = spMatched?.id || c.salespersonId || c.salespersonName;
      const resolvedBranch = resolveConveyanceBranch(c);
      const mealInfo = resolveVoucherMealBreakdown(c);
      let record = map.get(key);
      if (!record) {
        record = {
          userId: spMatched?.id || c.salespersonId || key,
          userName: spMatched?.name || c.salespersonName || 'Unknown Officer',
          userCode: spMatched?.code || c.salesmanCode || '',
          designation: mealInfo.designationLabel,
          branchName: resolvedBranch.branchName,
          rateSetting: mealInfo.setting,
          vouchers: [],
          totalDays: 0,
          totalTravelFare: 0,
          totalBreakfast: 0,
          totalLunch: 0,
          totalDinner: 0,
          totalDailyAllowance: 0,
          totalHotelBill: 0,
          grandTotal: 0,
          pendingInChargeCount: 0,
          pendingAdminCount: 0,
          approvedCount: 0,
          dateSet: new Set<string>()
        };
        map.set(key, record);
      }

      record.vouchers.push(c);
      const dayKey = parseDateToISO(c.date) || c.date;
      if (dayKey) record.dateSet.add(dayKey);
      record.totalTravelFare += Number(c.conveyanceAmount) || 0;
      record.totalBreakfast += mealInfo.breakfast;
      record.totalLunch += mealInfo.lunch;
      record.totalDinner += mealInfo.dinner;
      record.totalDailyAllowance += Number(c.dailyAllowanceAmount) || 0;
      record.totalHotelBill += c.hasHotelBill ? Number(c.hotelAmount) || 0 : 0;
      record.grandTotal += Number(c.totalAmount) || 0;

      if (c.status === 'pending_incharge') record.pendingInChargeCount++;
      if (c.status === 'pending_admin') record.pendingAdminCount++;
      if (c.status === 'approved') record.approvedCount++;
    });

    // Sort vouchers inside each user Date Serial Wise (chronological ascending) & finalize distinct day count
    map.forEach((r) => {
      r.vouchers.sort(compareConveyancesDateAsc);
      r.totalDays = r.dateSet.size || r.vouchers.length;
    });

    return Array.from(map.values()).sort((a, b) => b.grandTotal - a.grandTotal);
  }, [filteredConveyances, effectiveBranches, effectiveSalespersons, allowanceSettings]);

  // Group Filtered Conveyances by Sales Center -> Marketing Person -> Date-Wise Vouchers
  const salesCenterRollups = useMemo(() => {
    type OfficerInCenter = {
      officerKey: string;
      userId: string;
      userName: string;
      userCode: string;
      designation: string;
      rateSetting: DesignationAllowanceSetting;
      vouchers: ConveyanceEntry[];
      totalDays: number;
      totalTravelFare: number;
      totalBreakfast: number;
      totalLunch: number;
      totalDinner: number;
      totalDailyAllowance: number;
      totalHotelBill: number;
      grandTotal: number;
      pendingInChargeCount: number;
      pendingAdminCount: number;
      approvedCount: number;
      rejectedCount: number;
      dateSet: Set<string>;
    };

    const map = new Map<
      string,
      {
        branchKey: string;
        branchName: string;
        vouchers: ConveyanceEntry[];
        officers: OfficerInCenter[];
        officerMap: Map<string, OfficerInCenter>;
        totalDays: number;
        totalTravelFare: number;
        totalBreakfast: number;
        totalLunch: number;
        totalDinner: number;
        totalDailyAllowance: number;
        totalHotelBill: number;
        grandTotal: number;
        pendingInChargeCount: number;
        pendingAdminCount: number;
        approvedCount: number;
        rejectedCount: number;
        dateSet: Set<string>;
        officerSet: Set<string>;
      }
    >();

    // Canonical primary Sales Center per officer so one Marketing Person never splits across multiple centers
    const officerPrimaryCenter = new Map<string, { branchKey: string; branchName: string }>();
    filteredConveyances.forEach((c) => {
      const spInfo = resolveConveyanceSalesperson(c);
      const officerKey = (
        spInfo?.id ||
        spInfo?.code ||
        c.salespersonId ||
        c.salesmanCode ||
        c.salespersonName ||
        'unknown-officer'
      )
        .trim()
        .toLowerCase()
        .replace(/\s+/g, ' ');
      if (officerPrimaryCenter.has(officerKey)) return;
      if (spInfo) {
        const spAssigned = resolveSalespersonAssignedBranch(spInfo);
        if (spAssigned) {
          officerPrimaryCenter.set(officerKey, spAssigned);
          return;
        }
      }
      officerPrimaryCenter.set(officerKey, resolveConveyanceBranch(c));
    });

    filteredConveyances.forEach((c) => {
      const spInfo = resolveConveyanceSalesperson(c);
      const officerKey = (
        spInfo?.id ||
        spInfo?.code ||
        c.salespersonId ||
        c.salesmanCode ||
        c.salespersonName ||
        'unknown-officer'
      )
        .trim()
        .toLowerCase()
        .replace(/\s+/g, ' ');
      const { branchKey, branchName } = officerPrimaryCenter.get(officerKey) || resolveConveyanceBranch(c);
      const mealInfo = resolveVoucherMealBreakdown(c);
      let record = map.get(branchKey);
      if (!record) {
        record = {
          branchKey,
          branchName,
          vouchers: [],
          officers: [],
          officerMap: new Map<string, OfficerInCenter>(),
          totalDays: 0,
          totalTravelFare: 0,
          totalBreakfast: 0,
          totalLunch: 0,
          totalDinner: 0,
          totalDailyAllowance: 0,
          totalHotelBill: 0,
          grandTotal: 0,
          pendingInChargeCount: 0,
          pendingAdminCount: 0,
          approvedCount: 0,
          rejectedCount: 0,
          dateSet: new Set<string>(),
          officerSet: new Set<string>()
        };
        map.set(branchKey, record);
      }

      record.vouchers.push(c);
      const dayKey = parseDateToISO(c.date) || c.date;
      if (dayKey) record.dateSet.add(dayKey);
      if (spInfo?.name || c.salespersonName) record.officerSet.add(spInfo?.name || c.salespersonName);
      record.totalTravelFare += Number(c.conveyanceAmount) || 0;
      record.totalBreakfast += mealInfo.breakfast;
      record.totalLunch += mealInfo.lunch;
      record.totalDinner += mealInfo.dinner;
      record.totalDailyAllowance += Number(c.dailyAllowanceAmount) || 0;
      record.totalHotelBill += c.hasHotelBill ? Number(c.hotelAmount) || 0 : 0;
      record.grandTotal += Number(c.totalAmount) || 0;

      if (c.status === 'pending_incharge') record.pendingInChargeCount++;
      if (c.status === 'pending_admin') record.pendingAdminCount++;
      if (c.status === 'approved') record.approvedCount++;
      if (c.status === 'rejected') record.rejectedCount++;

      // Nested Marketing Person rollup strictly inside their assigned Sales Center
      let officer = record.officerMap.get(officerKey);
      if (!officer) {
        officer = {
          officerKey,
          userId: spInfo?.id || c.salespersonId || officerKey,
          userName: spInfo?.name || c.salespersonName || 'Unknown Officer',
          userCode: spInfo?.code || c.salesmanCode || '',
          designation: mealInfo.designationLabel,
          rateSetting: mealInfo.setting,
          vouchers: [],
          totalDays: 0,
          totalTravelFare: 0,
          totalBreakfast: 0,
          totalLunch: 0,
          totalDinner: 0,
          totalDailyAllowance: 0,
          totalHotelBill: 0,
          grandTotal: 0,
          pendingInChargeCount: 0,
          pendingAdminCount: 0,
          approvedCount: 0,
          rejectedCount: 0,
          dateSet: new Set<string>()
        };
        record.officerMap.set(officerKey, officer);
      }

      officer.vouchers.push(c);
      if (dayKey) officer.dateSet.add(dayKey);
      officer.totalTravelFare += Number(c.conveyanceAmount) || 0;
      officer.totalBreakfast += mealInfo.breakfast;
      officer.totalLunch += mealInfo.lunch;
      officer.totalDinner += mealInfo.dinner;
      officer.totalDailyAllowance += Number(c.dailyAllowanceAmount) || 0;
      officer.totalHotelBill += c.hasHotelBill ? Number(c.hotelAmount) || 0 : 0;
      officer.grandTotal += Number(c.totalAmount) || 0;
      if (c.status === 'pending_incharge') officer.pendingInChargeCount++;
      if (c.status === 'pending_admin') officer.pendingAdminCount++;
      if (c.status === 'approved') officer.approvedCount++;
      if (c.status === 'rejected') officer.rejectedCount++;
    });

    map.forEach((r) => {
      r.vouchers.sort(compareConveyancesDateAsc);
      r.totalDays = r.dateSet.size || r.vouchers.length;
      r.officerMap.forEach((off) => {
        off.vouchers.sort(compareConveyancesDateAsc);
        off.totalDays = off.dateSet.size || off.vouchers.length;
      });
      r.officers = Array.from(r.officerMap.values()).sort((a, b) => b.grandTotal - a.grandTotal);
    });

    return Array.from(map.values()).sort((a, b) => b.grandTotal - a.grandTotal);
  }, [filteredConveyances, effectiveBranches, effectiveSalespersons, allowanceSettings]);

  // Total summary metrics
  const summaryTotals = useMemo(() => {
    const totalVouchers = filteredConveyances.length;
    const totalAmount = filteredConveyances.reduce((acc, c) => acc + (Number(c.totalAmount) || 0), 0);
    const pendingInCharge = filteredConveyances.filter((c) => c.status === 'pending_incharge').length;
    const pendingAdmin = filteredConveyances.filter((c) => c.status === 'pending_admin').length;
    const approved = filteredConveyances.filter((c) => c.status === 'approved').length;
    return { totalVouchers, totalAmount, pendingInCharge, pendingAdmin, approved };
  }, [filteredConveyances]);

  return (
    <div id="conveyance-manager-wrapper" className="space-y-4 font-sans text-slate-900">
      {/* Toast Notification */}
      {notification && (
        <div
          className={`fixed top-4 right-4 z-50 px-4 py-2.5 rounded-xl shadow-xl flex items-center space-x-2 text-xs font-bold text-white transition-all border ${
            notification.type === 'success' ? 'bg-emerald-600 border-emerald-700' : 'bg-rose-600 border-rose-700'
          }`}
        >
          {notification.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-white" />
          ) : (
            <AlertCircle className="w-4 h-4 text-white" />
          )}
          <span>{notification.text}</span>
        </div>
      )}

      {/* Top Main Navigation Bar (Hidden in list-wise approval mode; clean select in normal mode) */}
      {initialMode !== 'approval' && (
        <div className="bg-white text-slate-900 border-2 border-slate-400 rounded-xl px-4 py-2.5 shadow-sm flex items-center justify-between gap-3 flex-wrap">
          <h1 className="text-sm sm:text-base font-black tracking-tight text-slate-900 truncate">
            Daily Conveyance &amp; Tour Voucher
          </h1>

          <div className="flex items-center gap-2">
            <label className="text-[11px] font-bold text-slate-700 uppercase tracking-wider">View:</label>
            <select
              value={activeSubTab}
              onChange={(e) => setActiveSubTab(e.target.value as 'create' | 'list')}
              className="bg-white border border-slate-400 text-slate-900 rounded-lg px-3 py-1.5 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-slate-500 cursor-pointer"
            >
              <option value="create">Create Voucher</option>
              <option value="list">Directory &amp; Approvals ({userRollups.length})</option>
            </select>
          </div>
        </div>
      )}

      {/* VIEW 1: CREATE DAILY CONVEYANCE VOUCHER (CLEAN PAPER FORM) */}
      {activeSubTab === 'create' && (
        <div className="bg-white rounded-xl p-4 sm:p-6 space-y-5 text-slate-900 border-2 border-slate-400 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b-2 border-slate-800">
            <div className="flex items-center space-x-2">
              <Calendar className="w-5 h-5 text-slate-800" />
              <h2 className="text-base font-black text-slate-900 uppercase tracking-tight">
                {editingId ? 'Edit Conveyance Voucher' : 'Create Daily Conveyance Voucher'}
              </h2>
            </div>
            <span className="text-xs text-slate-600 font-semibold">
              Starts with 1 line · Auto-adds next leg up to return to start point
            </span>
          </div>

          <form onSubmit={handleSubmitConveyance} className="space-y-4">
            {/* Header Selection Fields: Date, Officer, Branch */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-50 p-3.5 rounded-lg border border-slate-300">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1 flex items-center space-x-1">
                  <Calendar className="w-3.5 h-3.5 text-slate-700" />
                  <span>Voucher Date (dd.mm.yy) *</span>
                </label>
                <DateInputWithPicker
                  value={voucherDate}
                  onChange={setVoucherDate}
                  valueFormat="iso"
                  theme="light"
                  required
                  inputClassName="p-2 text-xs font-semibold text-slate-900 bg-white border border-slate-400"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1 flex items-center space-x-1">
                  <User className="w-3.5 h-3.5 text-slate-700" />
                  <span>Sales Officer / User *</span>
                </label>
                <select
                  value={selectedSalespersonId}
                  onChange={(e) => {
                    const nextSpId = e.target.value;
                    setSelectedSalespersonId(nextSpId);
                    setIsDailyAllowanceCustom(false);
                    const matchedSp = effectiveSalespersons.find((sp) => sp.id === nextSpId) || null;
                    const nextBr = resolveSalespersonBranchOption(matchedSp);
                    setSelectedBranchId(nextBr.branchId);
                  }}
                  disabled={!isSuperAdmin && !isAdminUser && !isUserInCharge && currentUser?.id !== undefined}
                  className="w-full p-2 border border-slate-400 rounded-lg text-xs font-semibold text-slate-900 bg-white focus:ring-2 focus:ring-slate-500 disabled:bg-slate-100 disabled:text-slate-700"
                >
                  {(isAdminUser ? effectiveSalespersons : salespersons).map((sp) => {
                    const desig = (sp.designation || sp.role || '').trim();
                    return (
                      <option key={sp.id} value={sp.id}>
                        {sp.name} {sp.code ? `(${sp.code})` : ''}{desig ? ` — ${desig}` : ''}
                      </option>
                    );
                  })}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1 flex items-center justify-between gap-1">
                  <span className="flex items-center space-x-1">
                    <Building2 className="w-3.5 h-3.5 text-slate-700" />
                    <span>Sales Center / Showroom *</span>
                  </span>
                  {resolvedSpBranch.isLocked && (
                    <span className="inline-flex items-center gap-0.5 text-[9.5px] font-extrabold text-emerald-800 bg-emerald-50 border border-emerald-300 px-1.5 py-0.2 rounded">
                      <Lock className="w-2.5 h-2.5" />
                      Auto-Locked
                    </span>
                  )}
                </label>
                <select
                  value={selectedBranchId}
                  onChange={(e) => setSelectedBranchId(e.target.value)}
                  disabled={resolvedSpBranch.isLocked || !isAdminUser}
                  title={
                    resolvedSpBranch.isLocked
                      ? `Automatically set & locked from ${selectedSalesperson?.name || 'Sales Officer'}'s assigned Sales Center`
                      : 'Select Sales Center'
                  }
                  className="w-full p-2 border border-slate-400 rounded-lg text-xs font-semibold text-slate-900 bg-white focus:ring-2 focus:ring-slate-500 disabled:bg-slate-100 disabled:text-slate-800 disabled:cursor-not-allowed"
                >
                  {isAdminUser && !resolvedSpBranch.isLocked && (
                    <option value="ALL">All Sales Centers</option>
                  )}
                  {resolvedSpBranch.isLocked &&
                    resolvedSpBranch.branchId &&
                    !effectiveBranches.some(
                      (b) => normalizeConveyanceBranchId(b.id) === normalizeConveyanceBranchId(resolvedSpBranch.branchId)
                    ) && (
                      <option value={resolvedSpBranch.branchId}>{resolvedSpBranch.branchName}</option>
                    )}
                  {effectiveBranches.map((br) => (
                    <option key={br.id} value={br.id}>
                      {br.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Selected Officer Designation & Lunch/Hotel Bill Setting Meal Rates Card */}
            <div className="bg-slate-50 px-3.5 py-2.5 rounded-lg border border-slate-300 flex flex-wrap items-center justify-between gap-2.5 text-xs">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-600">
                  Officer Designation:
                </span>
                <span className="px-2 py-0.5 rounded bg-indigo-50 border border-indigo-300 text-indigo-900 font-black text-[11px]">
                  {selectedSpAllowanceInfo.designationLabel}
                </span>
                <span className="text-[10px] text-slate-500 font-semibold">
                  (Rate Slab: {selectedAllowanceRates.designation})
                </span>
              </div>
              <div className="flex items-center gap-2 flex-wrap font-mono">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 border border-amber-300 text-amber-900 text-[11px] font-bold">
                  <Coffee className="w-3 h-3 text-amber-700" />
                  Breakfast: ৳{selectedAllowanceRates.breakfast}
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 border border-emerald-300 text-emerald-900 text-[11px] font-bold">
                  <Utensils className="w-3 h-3 text-emerald-700" />
                  Lunch: ৳{selectedAllowanceRates.lunch}
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-50 border border-indigo-300 text-indigo-900 text-[11px] font-bold">
                  <Moon className="w-3 h-3 text-indigo-700" />
                  Dinner: ৳{selectedAllowanceRates.dinner}
                </span>
              </div>
            </div>

            {/* Journey Movement Legs Table */}
            <div className="border-2 border-slate-400 rounded-lg overflow-hidden bg-white">
              <div className="bg-slate-100 px-4 py-2 border-b border-slate-400 flex items-center justify-between flex-wrap gap-2">
                <span className="text-xs font-black text-slate-900 uppercase tracking-wider">
                  Movement Legs &amp; Travel Fares
                </span>
                {isReturnedToStart && (
                  <span className="text-[10px] font-bold text-emerald-900 bg-emerald-50 border border-emerald-400 px-2.5 py-0.5 rounded-full flex items-center space-x-1">
                    <CheckCircle2 className="w-3 h-3 text-emerald-700" />
                    <span>Returned to Starting Point ({journeyRows[0]?.from})</span>
                  </span>
                )}
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 text-slate-900 font-bold border-b-2 border-slate-800 uppercase text-[10px]">
                      <th className="p-2.5 w-12 text-center border-r border-slate-300">Leg #</th>
                      <th className="p-2.5 min-w-[160px] border-r border-slate-300">From (Starting Location)</th>
                      <th className="p-2.5 min-w-[160px] border-r border-slate-300">To (Destination)</th>
                      <th className="p-2.5 w-40 min-w-[140px] border-r border-slate-300">By (Transport)</th>
                      <th className="p-2.5 w-32 text-right border-r border-slate-300">Fare / Taka</th>
                      <th className="p-2.5 w-12 text-center"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-300 bg-white">
                    {journeyRows.map((leg, idx) => (
                      <tr key={leg.id || idx} className="hover:bg-slate-50">
                        <td className="p-2.5 text-center font-mono font-bold text-slate-700 border-r border-slate-200">
                          {idx + 1}
                        </td>
                        <td className="p-2 border-r border-slate-200">
                          <input
                            type="text"
                            required
                            placeholder={idx === 0 ? 'e.g. Sales Center / Residence' : 'Starting location'}
                            value={leg.from}
                            onChange={(e) => handleJourneyLegChange(idx, 'from', e.target.value)}
                            className="w-full p-1.5 bg-white border border-slate-400 rounded text-xs font-semibold text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:ring-1 focus:ring-slate-400"
                          />
                        </td>
                        <td className="p-2 border-r border-slate-200">
                          <input
                            type="text"
                            required
                            placeholder="e.g. Madhupur Bazar / Client Shop"
                            value={leg.to}
                            onChange={(e) => handleJourneyLegChange(idx, 'to', e.target.value)}
                            className="w-full p-1.5 bg-white border border-slate-400 rounded text-xs font-semibold text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:ring-1 focus:ring-slate-400"
                          />
                        </td>
                        <td className="p-2 border-r border-slate-200">
                          <select
                            value={leg.by || 'Bus'}
                            onChange={(e) => handleJourneyLegChange(idx, 'by', e.target.value)}
                            className="w-full p-1.5 border border-slate-400 rounded text-xs font-semibold text-slate-900 focus:border-slate-900 focus:ring-1 focus:ring-slate-400 bg-white"
                          >
                            {leg.by && !TRANSPORT_MODES.includes(leg.by) && (
                              <option value={leg.by}>{leg.by}</option>
                            )}
                            {TRANSPORT_MODES.map((mode) => (
                              <option key={mode} value={mode}>
                                {mode}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="p-2 text-right border-r border-slate-200">
                          <input
                            type="number"
                            min="0"
                            placeholder="0"
                            value={leg.taka || ''}
                            onChange={(e) => handleJourneyLegChange(idx, 'taka', parseFloat(e.target.value) || 0)}
                            className="w-full p-1.5 bg-white border border-slate-400 rounded text-xs font-mono font-bold text-slate-900 focus:border-slate-900 focus:ring-1 focus:ring-slate-400 text-right"
                          />
                        </td>
                        <td className="p-2 text-center">
                          {journeyRows.length > 1 && (
                            <button
                              type="button"
                              onClick={() => handleRemoveLeg(idx)}
                              className="p-1 text-slate-500 hover:text-rose-700 rounded transition-colors cursor-pointer"
                              title="Delete Leg"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="p-2.5 bg-slate-50 border-t border-slate-300 flex items-center justify-between">
                <button
                  type="button"
                  onClick={handleAddLeg}
                  className="px-3 py-1.5 bg-white hover:bg-slate-100 text-slate-900 border border-slate-400 rounded-lg text-xs font-bold flex items-center space-x-1 transition-colors cursor-pointer shadow-2xs"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>+ Add Travel Leg</span>
                </button>
                <div className="text-xs font-bold text-slate-700">
                  Total Travel Fare: <span className="font-mono text-slate-950 font-black">৳{totalTravelFare.toLocaleString('en-IN')}</span>
                </div>
              </div>
            </div>

            {/* Daily Allowance Line */}
            <div className="bg-slate-50 p-3 rounded-lg border border-slate-300 space-y-2.5 text-xs">
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                <div className="flex items-center space-x-2 flex-wrap gap-y-1">
                  <Utensils className="w-4 h-4 text-slate-700 flex-shrink-0" />
                  <span className="font-bold text-slate-900">Daily Allowance (Food):</span>
                  <select
                    value={dailyAllowanceType}
                    onChange={(e) => handleDailyAllowanceChange(e.target.value as DailyAllowanceType)}
                    className="p-1.5 border border-slate-400 rounded text-xs font-bold text-slate-900 bg-white focus:ring-1 focus:ring-slate-500"
                  >
                    <option value="None">None (৳0)</option>
                    <option value="Breakfast">
                      Breakfast (৳{computeMealBreakdownForType('Breakfast', selectedAllowanceRates).total})
                    </option>
                    <option value="Lunch">
                      Lunch (৳{computeMealBreakdownForType('Lunch', selectedAllowanceRates).total})
                    </option>
                    <option value="Dinner">
                      Dinner (৳{computeMealBreakdownForType('Dinner', selectedAllowanceRates).total})
                    </option>
                    <option value="Breakfast & Lunch">
                      Breakfast &amp; Lunch (৳{computeMealBreakdownForType('Breakfast & Lunch', selectedAllowanceRates).total})
                    </option>
                    <option value="Lunch & Dinner">
                      Lunch &amp; Dinner (৳{computeMealBreakdownForType('Lunch & Dinner', selectedAllowanceRates).total})
                    </option>
                    <option value="Full Day">
                      Full Day (৳{computeMealBreakdownForType('Full Day', selectedAllowanceRates).total})
                    </option>
                  </select>
                </div>

                <div className="flex items-center space-x-2">
                  <label className="text-[11px] font-bold text-slate-700 uppercase">DA Amount (Tk):</label>
                  <input
                    type="number"
                    min="0"
                    value={dailyAllowanceAmount}
                    onChange={(e) => {
                      setIsDailyAllowanceCustom(true);
                      setDailyAllowanceAmount(parseFloat(e.target.value) || 0);
                    }}
                    className="w-28 p-1.5 border border-slate-400 rounded font-mono font-bold text-slate-900 text-right bg-white focus:ring-1 focus:ring-slate-500"
                  />
                </div>
              </div>

              {/* Active Voucher Meal Breakdown: Breakfast / Lunch / Dinner */}
              <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-200">
                <div
                  className={`px-2.5 py-1.5 rounded border flex items-center justify-between ${
                    activeFormMealBreakdown.breakfast > 0
                      ? 'bg-amber-50 border-amber-400 text-amber-950'
                      : 'bg-white border-slate-300 text-slate-500'
                  }`}
                >
                  <span className="font-bold flex items-center gap-1 text-[11px]">
                    <Coffee className="w-3 h-3" />
                    Breakfast
                  </span>
                  <span className="font-mono font-black text-xs">
                    ৳{activeFormMealBreakdown.breakfast.toLocaleString('en-IN')}
                  </span>
                </div>
                <div
                  className={`px-2.5 py-1.5 rounded border flex items-center justify-between ${
                    activeFormMealBreakdown.lunch > 0
                      ? 'bg-emerald-50 border-emerald-400 text-emerald-950'
                      : 'bg-white border-slate-300 text-slate-500'
                  }`}
                >
                  <span className="font-bold flex items-center gap-1 text-[11px]">
                    <Utensils className="w-3 h-3" />
                    Lunch
                  </span>
                  <span className="font-mono font-black text-xs">
                    ৳{activeFormMealBreakdown.lunch.toLocaleString('en-IN')}
                  </span>
                </div>
                <div
                  className={`px-2.5 py-1.5 rounded border flex items-center justify-between ${
                    activeFormMealBreakdown.dinner > 0
                      ? 'bg-indigo-50 border-indigo-400 text-indigo-950'
                      : 'bg-white border-slate-300 text-slate-500'
                  }`}
                >
                  <span className="font-bold flex items-center gap-1 text-[11px]">
                    <Moon className="w-3 h-3" />
                    Dinner
                  </span>
                  <span className="font-mono font-black text-xs">
                    ৳{activeFormMealBreakdown.dinner.toLocaleString('en-IN')}
                  </span>
                </div>
              </div>
            </div>

            {/* Hotel Bill Checkbox & Line */}
            <div className="bg-slate-50 p-3 rounded-lg border border-slate-300 space-y-2.5 text-xs">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <label className="flex items-center space-x-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={hasHotelBill}
                    onChange={(e) => setHasHotelBill(e.target.checked)}
                    className="w-4 h-4 rounded text-slate-900 focus:ring-slate-500 border-slate-500 bg-white cursor-pointer"
                  />
                  <span className="font-bold text-slate-900 flex items-center space-x-1">
                    <Hotel className="w-4 h-4 text-slate-700" />
                    <span>Include Hotel Bill / Night Stay</span>
                  </span>
                </label>
                {hasHotelBill && (
                  <span className="text-[11px] text-slate-600 font-semibold">
                    Memo / Receipt required for accounts audit
                  </span>
                )}
              </div>

              {hasHotelBill && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1 animate-in fade-in">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-700 uppercase mb-1">Hotel Name</label>
                    <input
                      type="text"
                      placeholder="e.g. Hotel Al-Razzak, Tangail"
                      value={hotelName}
                      onChange={(e) => setHotelName(e.target.value)}
                      className="w-full p-1.5 border border-slate-400 rounded text-xs font-semibold bg-white text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-700 uppercase mb-1">Receipt / Memo Ref</label>
                    <input
                      type="text"
                      placeholder="e.g. Memo # 4128"
                      value={hotelReceiptNo}
                      onChange={(e) => setHotelReceiptNo(e.target.value)}
                      className="w-full p-1.5 border border-slate-400 rounded text-xs font-semibold bg-white text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-700 uppercase mb-1 text-right">Hotel Amount (Tk) *</label>
                    <input
                      type="number"
                      min="0"
                      required={hasHotelBill}
                      placeholder="0"
                      value={hotelAmount || ''}
                      onChange={(e) => setHotelAmount(parseFloat(e.target.value) || 0)}
                      className="w-full p-1.5 border border-slate-400 rounded text-xs font-mono font-bold text-right text-slate-900 bg-white"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Total Conveyance Amount Line */}
            <div className="bg-slate-100 text-slate-900 p-3.5 rounded-lg border-2 border-slate-800 flex items-center justify-between text-xs">
              <span className="font-black text-slate-900 uppercase tracking-wide">
                Total Conveyance Amount (Fare + D.A. + Hotel):
              </span>
              <span className="text-lg font-black font-mono text-slate-950">
                ৳{grandTotalAmount.toLocaleString('en-IN')}
              </span>
            </div>

            {/* In Word Line */}
            <div className="bg-white p-3 rounded-lg border border-slate-400 text-xs flex items-center space-x-2">
              <span className="font-extrabold text-slate-700 uppercase text-[10px]">In Word:</span>
              <span className="font-bold text-slate-900">
                {convertToTakaWords(grandTotalAmount)}
              </span>
            </div>

            {/* Next Line: Reset and Submit */}
            <div className="flex items-center justify-end space-x-2 pt-3 border-t border-slate-300">
              <button
                type="button"
                onClick={handleResetForm}
                className="px-4 py-2 bg-white hover:bg-slate-100 text-slate-800 border border-slate-400 rounded-lg text-xs font-bold transition-colors cursor-pointer"
              >
                Reset Form
              </button>
              <button
                type="submit"
                className="px-6 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-black shadow-sm transition-colors cursor-pointer flex items-center space-x-1.5"
              >
                <Check className="w-4 h-4" />
                <span>{editingId ? 'Update Conveyance Voucher' : 'Submit Conveyance Bill'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* VIEW 2: APPROVAL MODE — SALES CENTER WISE & MARKETING OFFICER WISE WITH DATE SERIAL EXPANSION */}
      {activeSubTab === 'list' && initialMode === 'approval' && (
        <div className="space-y-4">
          {/* Summary Metric KPI Cards */}
          <div className={`grid grid-cols-2 ${isAdminUser ? 'sm:grid-cols-4' : 'sm:grid-cols-5'} gap-3`}>
            <div className="bg-white p-3 rounded-xl border-2 border-slate-300 shadow-2xs">
              <span className="text-[10px] font-bold text-slate-600 uppercase">Total Vouchers</span>
              <div className="text-lg font-black font-mono text-slate-900">{summaryTotals.totalVouchers}</div>
              <span className="text-[10px] text-slate-500">
                {salesCenterRollups.length} centers · {userRollups.length} officers
              </span>
            </div>
            {!isAdminUser && (
              <div className="bg-white p-3 rounded-xl border-2 border-amber-300 shadow-2xs">
                <span className="text-[10px] font-bold text-amber-800 uppercase">Pending In-Charge</span>
                <div className="text-lg font-black font-mono text-amber-700">{summaryTotals.pendingInCharge}</div>
                <span className="text-[10px] text-slate-500">Awaiting In-Charge review</span>
              </div>
            )}
            <div className="bg-white p-3 rounded-xl border-2 border-indigo-300 shadow-2xs">
              <span className="text-[10px] font-bold text-indigo-800 uppercase">Pending Admin</span>
              <div className="text-lg font-black font-mono text-indigo-700">{summaryTotals.pendingAdmin}</div>
              <span className="text-[10px] text-slate-500">Ready for Admin approval</span>
            </div>
            <div className="bg-white p-3 rounded-xl border-2 border-emerald-300 shadow-2xs">
              <span className="text-[10px] font-bold text-emerald-800 uppercase">Approved</span>
              <div className="text-lg font-black font-mono text-emerald-700">{summaryTotals.approved}</div>
              <span className="text-[10px] text-slate-500">Approved &amp; booked</span>
            </div>
            <div className="bg-white p-3 rounded-xl border-2 border-slate-400 shadow-2xs">
              <span className="text-[10px] font-bold text-slate-700 uppercase">Grand Total Amount</span>
              <div className="text-lg font-black font-mono text-slate-950">৳{summaryTotals.totalAmount.toLocaleString('en-IN')}</div>
              <span className="text-[10px] text-slate-500">Total conveyance bills</span>
            </div>
          </div>

          {/* Filter Toolbar */}
          <div className="bg-white text-slate-900 p-2.5 px-3.5 rounded-xl shadow-xs border-2 border-slate-300 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center space-x-2 flex-wrap gap-y-2">
              <div className="flex items-center space-x-1.5 bg-slate-50 px-2.5 py-1 h-[34px] rounded-lg border border-slate-300">
                <span className="text-[11px] font-bold text-slate-700">From:</span>
                <DateInputWithPicker
                  value={filterStartDate}
                  valueFormat="iso"
                  theme="light"
                  onChange={(val) => setFilterStartDate(val)}
                  className="w-[108px]"
                  inputClassName="text-xs py-0.5 px-1.5 bg-white text-slate-900 border border-slate-300"
                  title="Pick From Date (dd.mm.yy)"
                />
                <span className="text-[11px] font-bold text-slate-700">To:</span>
                <DateInputWithPicker
                  value={filterEndDate}
                  valueFormat="iso"
                  theme="light"
                  onChange={(val) => setFilterEndDate(val)}
                  className="w-[108px]"
                  inputClassName="text-xs py-0.5 px-1.5 bg-white text-slate-900 border border-slate-300"
                  title="Pick To Date (dd.mm.yy)"
                />
              </div>

              {isSuperAdmin && (
                <div className="flex items-center space-x-1.5 bg-slate-50 px-2.5 py-1 h-[34px] rounded-lg border border-slate-300">
                  <span className="text-[11px] font-bold text-slate-700 whitespace-nowrap">Sales Center:</span>
                  <select
                    value={filterBranchId}
                    onChange={(e) => setFilterBranchId(e.target.value)}
                    className="bg-white text-slate-900 text-xs font-bold focus:outline-none cursor-pointer"
                  >
                    <option value="ALL">All Sales Centers</option>
                    {effectiveBranches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="flex items-center space-x-1.5 bg-slate-50 px-2.5 py-1 h-[34px] rounded-lg border border-slate-300">
                <span className="text-[11px] font-bold text-slate-700 whitespace-nowrap">Status:</span>
                <select
                  value={filterStatus}
                  onChange={(e) => setFilterStatus(e.target.value)}
                  className="bg-white text-slate-900 text-xs font-bold focus:outline-none cursor-pointer"
                >
                  <option value="ALL">All Statuses</option>
                  {!isAdminUser && <option value="pending_incharge">Pending In-Charge</option>}
                  <option value="pending_admin">Pending Admin</option>
                  <option value="approved">Approved</option>
                  <option value="rejected">Rejected</option>
                </select>
              </div>

              <div className="relative min-w-[170px]">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  placeholder="Search officer, sales center..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-8 pr-7 py-1.5 h-[34px] bg-white text-slate-900 placeholder:text-slate-400 rounded-lg border border-slate-300 text-xs font-medium focus:outline-none focus:ring-1 focus:ring-slate-500"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-900 p-0.5 text-xs font-bold cursor-pointer"
                  >
                    ✕
                  </button>
                )}
              </div>
            </div>

            {(filterStartDate || filterEndDate || filterBranchId !== 'ALL' || filterStatus !== 'ALL' || searchQuery) && (
              <button
                type="button"
                onClick={() => {
                  setFilterStartDate('');
                  setFilterEndDate('');
                  setFilterBranchId('ALL');
                  setFilterStatus('ALL');
                  setSearchQuery('');
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 h-[34px] bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-300 rounded-lg text-xs font-bold transition-colors cursor-pointer shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset</span>
              </button>
            )}
          </div>

          {/* UNIFIED HIERARCHY: SALES CENTER -> MARKETING PERSON -> DATE-WISE BILL DETAILS */}
          <div className="bg-white rounded-xl overflow-hidden text-slate-900 border-2 border-slate-400 shadow-sm">
            <div className="bg-slate-100 px-4 py-2.5 border-b-2 border-slate-400 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Building2 className="w-4 h-4 text-slate-800" />
                <span className="text-xs font-black text-slate-900 uppercase tracking-wider">
                  Sales Center Wise Approve Conveyance ({salesCenterRollups.length} Centers · {userRollups.length} Officers)
                </span>
              </div>
              <span className="text-[11px] text-slate-600 font-semibold">
                Expand Sales Center → Marketing Person → Date-Wise Individual Bills
              </span>
            </div>

            {salesCenterRollups.length === 0 ? (
              <div className="p-8 text-center text-slate-500 text-xs">
                No sales center conveyance vouchers found for approval.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-100 text-slate-900 font-bold uppercase text-[10px] border-b-2 border-slate-800 select-none">
                      <th className="py-2.5 px-3 w-12 text-center">SL</th>
                      <th className="py-2.5 px-3">Sales Center / Marketing Person</th>
                      <th className="py-2.5 px-3 text-center w-28">Total Day</th>
                      <th className="py-2.5 px-3 text-right w-32">Total Conveyance</th>
                      <th className="py-2.5 px-3 text-right w-32">Total Amount</th>
                      <th className="py-2.5 px-3 text-right w-72">Status / Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-300 bg-white text-slate-800">
                    {salesCenterRollups.map((branchRow, bIdx) => {
                      const isExpanded = expandedBranchKeys.has(branchRow.branchKey);
                      const hasPendingIC = branchRow.pendingInChargeCount > 0;
                      const hasPendingAdmin = branchRow.pendingAdminCount > 0;
                      const canApproveCenter =
                        (hasPendingIC && isUserInCharge) || (hasPendingAdmin && isAdminUser);
                      const canRejectCenter =
                        (isUserInCharge || isAdminUser) &&
                        branchRow.vouchers.some((v) => v.status !== 'approved' && v.status !== 'rejected');

                      return (
                        <React.Fragment key={branchRow.branchKey}>
                          {/* LEVEL 1: SALES CENTER ROW */}
                          <tr
                            onClick={() => toggleBranchExpanded(branchRow.branchKey)}
                            className="hover:bg-slate-50 transition-colors cursor-pointer select-none bg-white"
                          >
                            <td className="py-3 px-3 text-center font-mono text-slate-600">{bIdx + 1}</td>
                            <td className="py-3 px-3">
                              <div className="flex items-center gap-2">
                                <span className="p-0.5 rounded text-slate-700">
                                  {isExpanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                                </span>
                                <div>
                                  <div className="font-black text-sm text-slate-900">{branchRow.branchName}</div>
                                  <div className="text-[10px] text-slate-600 font-medium">
                                    {branchRow.officers.length} Marketing {branchRow.officers.length === 1 ? 'Person' : 'Persons'} · {branchRow.vouchers.length} Voucher(s)
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="py-3 px-3 text-center font-mono">
                              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-slate-100 border border-slate-300 text-slate-900 font-bold">
                                {branchRow.totalDays} {branchRow.totalDays === 1 ? 'Day' : 'Days'}
                              </span>
                            </td>
                            <td className="py-3 px-3 text-right font-mono font-bold text-slate-900">
                              ৳{branchRow.totalTravelFare.toLocaleString('en-IN')}
                            </td>
                            <td className="py-3 px-3 text-right font-mono font-black text-emerald-800 text-sm">
                              ৳{branchRow.grandTotal.toLocaleString('en-IN')}
                            </td>
                            <td className="py-3 px-3 text-right" onClick={(e) => e.stopPropagation()}>
                              <div className="flex items-center justify-end gap-1.5 flex-wrap">
                                {hasPendingIC && (
                                  <span className="bg-amber-50 text-amber-900 text-[10px] font-black px-2 py-0.5 rounded-full border border-amber-400">
                                    {branchRow.pendingInChargeCount} Pending IC
                                  </span>
                                )}
                                {hasPendingAdmin && (
                                  <span className="bg-indigo-50 text-indigo-900 text-[10px] font-black px-2 py-0.5 rounded-full border border-indigo-400">
                                    {branchRow.pendingAdminCount} Pending Admin
                                  </span>
                                )}
                                {!hasPendingIC && !hasPendingAdmin && branchRow.approvedCount > 0 && (
                                  <span className="bg-emerald-50 text-emerald-900 text-[10px] font-black px-2 py-0.5 rounded-full border border-emerald-400">
                                    All Approved
                                  </span>
                                )}
                                {branchRow.rejectedCount > 0 && (
                                  <span className="bg-rose-50 text-rose-900 text-[10px] font-black px-2 py-0.5 rounded-full border border-rose-400">
                                    {branchRow.rejectedCount} Rejected
                                  </span>
                                )}
                                {canApproveCenter && (
                                  <button
                                    type="button"
                                    onClick={() => handleApproveAllForBranch(branchRow.branchKey, branchRow.branchName)}
                                    className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[10px] font-black transition-colors cursor-pointer"
                                  >
                                    Approve All
                                  </button>
                                )}
                                {canRejectCenter && (
                                  <button
                                    type="button"
                                    onClick={() => handleRejectBatch(branchRow.vouchers, branchRow.branchName)}
                                    className="px-2.5 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-[10px] font-black transition-colors cursor-pointer"
                                  >
                                    Reject All
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => toggleBranchExpanded(branchRow.branchKey)}
                                  className="px-2 py-1 bg-white hover:bg-slate-100 text-slate-800 border border-slate-400 rounded-lg text-[10px] font-bold cursor-pointer"
                                >
                                  {isExpanded ? 'Hide Persons' : 'View Persons'}
                                </button>
                              </div>
                            </td>
                          </tr>

                          {/* LEVEL 2: MARKETING PERSONS UNDER THIS SALES CENTER */}
                          {isExpanded && (
                            <tr>
                              <td colSpan={6} className="p-3 bg-slate-50 border-t border-slate-300">
                                <div className="space-y-2.5">
                                  {branchRow.officers.map((officer, oIdx) => {
                                    const centerUserKey = `${branchRow.branchKey}::${officer.officerKey}`;
                                    const isOfficerExpanded = expandedCenterUserKeys.has(centerUserKey);
                                    const hasOffPendingIC = officer.pendingInChargeCount > 0;
                                    const hasOffPendingAdmin = officer.pendingAdminCount > 0;
                                    const canApproveOfficer =
                                      (hasOffPendingIC && isUserInCharge) || (hasOffPendingAdmin && isAdminUser);
                                    const canRejectOfficer =
                                      (isUserInCharge || isAdminUser) &&
                                      officer.vouchers.some((v) => v.status !== 'approved' && v.status !== 'rejected');

                                    return (
                                      <div
                                        key={centerUserKey}
                                        className="rounded-lg border border-slate-400 bg-white overflow-hidden shadow-2xs"
                                      >
                                        {/* Marketing Person Header Row */}
                                        <div
                                          onClick={() => toggleCenterUserExpanded(centerUserKey)}
                                          className="px-3.5 py-2.5 hover:bg-slate-50 transition-colors cursor-pointer select-none flex flex-wrap items-center justify-between gap-3 bg-white"
                                        >
                                          <div className="flex items-center gap-3 min-w-0">
                                            <span className="font-mono text-xs text-slate-600 w-5 text-center shrink-0">
                                              {oIdx + 1}
                                            </span>
                                            <span className="p-0.5 rounded text-slate-700 shrink-0">
                                              {isOfficerExpanded ? (
                                                <ChevronDown className="w-4 h-4" />
                                              ) : (
                                                <ChevronRight className="w-4 h-4" />
                                              )}
                                            </span>
                                            <div className="min-w-0">
                                                <div className="flex items-center gap-2 flex-wrap">
                                                  <span className="font-black text-sm text-slate-900">
                                                    {officer.userName}
                                                  </span>
                                                  {officer.userCode && (
                                                    <span className="font-mono text-[10px] bg-slate-100 text-slate-800 border border-slate-300 px-1.5 py-0.5 rounded font-bold">
                                                      {officer.userCode}
                                                    </span>
                                                  )}
                                                  {officer.designation && (
                                                    <span className="text-[10px] bg-indigo-50 text-indigo-800 border border-indigo-200 px-1.5 py-0.5 rounded font-bold">
                                                      {officer.designation}
                                                    </span>
                                                  )}
                                                </div>
                                                <div className="text-[10px] text-slate-600 font-medium">
                                                  {branchRow.branchName} · {officer.vouchers.length} Voucher(s)
                                                </div>
                                              </div>
                                            </div>

                                            <div className="flex items-center gap-3 sm:gap-4 flex-wrap" onClick={(e) => e.stopPropagation()}>
                                              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-slate-100 border border-slate-300 text-slate-900 font-mono text-xs font-bold">
                                                {officer.totalDays} {officer.totalDays === 1 ? 'Day' : 'Days'}
                                              </span>

                                              <div className="text-right font-mono text-xs">
                                                <span className="text-[9px] text-slate-500 uppercase block font-sans">Fare</span>
                                                <span className="font-bold text-slate-900">৳{officer.totalTravelFare.toLocaleString('en-IN')}</span>
                                              </div>

                                              <div className="text-right font-mono text-xs">
                                                <span className="text-[9px] text-amber-700 uppercase block font-sans font-bold">Breakfast</span>
                                                <span className="font-bold text-amber-800">৳{officer.totalBreakfast.toLocaleString('en-IN')}</span>
                                              </div>

                                              <div className="text-right font-mono text-xs">
                                                <span className="text-[9px] text-emerald-700 uppercase block font-sans font-bold">Lunch</span>
                                                <span className="font-bold text-emerald-800">৳{officer.totalLunch.toLocaleString('en-IN')}</span>
                                              </div>

                                              <div className="text-right font-mono text-xs">
                                                <span className="text-[9px] text-indigo-700 uppercase block font-sans font-bold">Dinner</span>
                                                <span className="font-bold text-indigo-800">৳{officer.totalDinner.toLocaleString('en-IN')}</span>
                                              </div>

                                              <div className="text-right font-mono pl-2 border-l border-slate-300">
                                                <span className="text-[9px] text-slate-500 uppercase block font-sans">Total</span>
                                                <span className="font-black text-emerald-800 text-sm">৳{officer.grandTotal.toLocaleString('en-IN')}</span>
                                              </div>

                                              <div className="flex items-center justify-end gap-1.5 flex-wrap">
                                                {hasOffPendingIC && (
                                                  <span className="bg-amber-50 text-amber-900 text-[10px] font-black px-2 py-0.5 rounded-full border border-amber-400">
                                                    {officer.pendingInChargeCount} Pending IC
                                                  </span>
                                                )}
                                                {hasOffPendingAdmin && (
                                                  <span className="bg-indigo-50 text-indigo-900 text-[10px] font-black px-2 py-0.5 rounded-full border border-indigo-400">
                                                    {officer.pendingAdminCount} Pending Admin
                                                  </span>
                                                )}
                                                {!hasOffPendingIC && !hasOffPendingAdmin && officer.approvedCount > 0 && (
                                                  <span className="bg-emerald-50 text-emerald-900 text-[10px] font-black px-2 py-0.5 rounded-full border border-emerald-400">
                                                    All Approved
                                                  </span>
                                                )}
                                                {officer.rejectedCount > 0 && (
                                                  <span className="bg-rose-50 text-rose-900 text-[10px] font-black px-2 py-0.5 rounded-full border border-rose-400">
                                                    {officer.rejectedCount} Rejected
                                                  </span>
                                                )}
                                                {canApproveOfficer && (
                                                  <button
                                                    type="button"
                                                    onClick={() =>
                                                      handleApproveAllForUser(officer.userId, officer.userName, branchRow.branchKey)
                                                    }
                                                    className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[10px] font-black transition-colors cursor-pointer"
                                                  >
                                                    Approve All
                                                  </button>
                                                )}
                                                {canRejectOfficer && (
                                                  <button
                                                    type="button"
                                                    onClick={() =>
                                                      handleRejectBatch(
                                                        officer.vouchers,
                                                        `${officer.userName} (${branchRow.branchName})`
                                                      )
                                                    }
                                                    className="px-2.5 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-[10px] font-black transition-colors cursor-pointer"
                                                  >
                                                    Reject All
                                                  </button>
                                                )}
                                                <button
                                                  type="button"
                                                  onClick={() => toggleCenterUserExpanded(centerUserKey)}
                                                  className="px-2.5 py-1 bg-white hover:bg-slate-100 text-slate-800 border border-slate-400 rounded-lg text-[10px] font-bold cursor-pointer"
                                                >
                                                  {isOfficerExpanded ? 'Hide Dates' : 'View Dates'}
                                                </button>
                                              </div>
                                            </div>
                                          </div>

                                          {/* LEVEL 3: DATE-WISE INDIVIDUAL BILLS FOR THIS MARKETING PERSON */}
                                          {isOfficerExpanded && (
                                            <div className="p-2.5 bg-slate-50 border-t border-slate-300 overflow-x-auto">
                                              <table className="w-full text-left text-xs border-collapse bg-white">
                                                <thead>
                                                  <tr className="bg-slate-100 text-slate-900 font-bold border-b-2 border-slate-800 uppercase text-[10px]">
                                                    <th className="p-2 w-10 text-center">SL</th>
                                                    <th className="p-2 w-24">Date</th>
                                                    <th className="p-2 w-28">Voucher #</th>
                                                    <th className="p-2">Sales Center</th>
                                                    <th className="p-2 min-w-[170px]">Route (From → To)</th>
                                                    <th className="p-2 w-24">Mode</th>
                                                    <th className="p-2 w-24 text-right">Conveyance</th>
                                                    <th className="p-2 w-20 text-right text-amber-800">Breakfast</th>
                                                    <th className="p-2 w-20 text-right text-emerald-800">Lunch</th>
                                                    <th className="p-2 w-20 text-right text-indigo-800">Dinner</th>
                                                    <th className="p-2 w-20 text-right">Hotel</th>
                                                    <th className="p-2 w-24 text-right font-black text-slate-950">Total Amt</th>
                                                    <th className="p-2 w-28 text-center">Status</th>
                                                    <th className="p-2 w-36 text-center">Actions</th>
                                                  </tr>
                                                </thead>
                                                <tbody className="divide-y divide-slate-300 text-slate-800 bg-white">
                                                  {officer.vouchers.map((v, vIdx) => {
                                                    const isPendingIncharge = v.status === 'pending_incharge';
                                                    const isPendingAdmin = v.status === 'pending_admin';
                                                    const isApproved = v.status === 'approved';
                                                    const isRejected = v.status === 'rejected';
                                                    const vMeal = resolveVoucherMealBreakdown(v);
                                                    const canSingleApprove =
                                                      (isPendingIncharge && isUserInCharge) ||
                                                      (isPendingAdmin && isAdminUser);
                                                    const uniqueModes =
                                                      v.journeyRows && v.journeyRows.length > 0
                                                        ? Array.from(new Set(v.journeyRows.map((l) => l.by).filter(Boolean))).join(', ')
                                                        : v.transportMode || 'Bus';

                                                    return (
                                                      <tr key={v.id} className="hover:bg-slate-50 transition-colors">
                                                        <td className="p-2 text-center font-mono text-slate-600">{vIdx + 1}</td>
                                                        <td className="p-2 font-mono font-bold whitespace-nowrap">
                                                          <button
                                                            type="button"
                                                            onClick={() => setPreviewVoucher(v)}
                                                            className="text-blue-700 hover:underline cursor-pointer"
                                                          >
                                                            {formatDateDDMMYY(v.date) || v.date}
                                                          </button>
                                                        </td>
                                                        <td className="p-2 font-mono text-slate-900 font-bold">{v.voucherNo || '-'}</td>
                                                        <td className="p-2 text-slate-700">{branchRow.branchName}</td>
                                                        <td className="p-2 text-slate-700">
                                                          <span>{v.fromLocation || 'Start'}</span>
                                                          <span className="mx-1 text-slate-400">→</span>
                                                          <span className="font-semibold text-slate-900">{v.toLocation || 'End'}</span>
                                                        </td>
                                                        <td className="p-2 text-slate-700">{uniqueModes || 'Bus'}</td>
                                                        <td className="p-2 text-right font-mono">
                                                          ৳{(v.conveyanceAmount || 0).toLocaleString('en-IN')}
                                                        </td>
                                                        <td className="p-2 text-right font-mono font-bold text-amber-800">
                                                          {vMeal.breakfast > 0 ? `৳${vMeal.breakfast.toLocaleString('en-IN')}` : '-'}
                                                        </td>
                                                        <td className="p-2 text-right font-mono font-bold text-emerald-800">
                                                          {vMeal.lunch > 0 ? `৳${vMeal.lunch.toLocaleString('en-IN')}` : '-'}
                                                        </td>
                                                        <td className="p-2 text-right font-mono font-bold text-indigo-800">
                                                          {vMeal.dinner > 0 ? `৳${vMeal.dinner.toLocaleString('en-IN')}` : '-'}
                                                        </td>
                                                        <td className="p-2 text-right font-mono text-purple-800">
                                                          {v.hasHotelBill ? `৳${(v.hotelAmount || 0).toLocaleString('en-IN')}` : '-'}
                                                        </td>
                                                        <td className="p-2 text-right font-mono font-black text-emerald-800">
                                                          <button
                                                            type="button"
                                                            onClick={() => setPreviewVoucher(v)}
                                                            className="hover:underline cursor-pointer"
                                                          >
                                                            ৳{(v.totalAmount || 0).toLocaleString('en-IN')}
                                                          </button>
                                                        </td>
                                                      <td className="p-2 text-center">
                                                        {isPendingIncharge && (
                                                          <span className="bg-amber-50 text-amber-900 text-[10px] font-bold px-2 py-0.5 rounded-full border border-amber-400">
                                                            Pending IC
                                                          </span>
                                                        )}
                                                        {isPendingAdmin && (
                                                          <span className="bg-indigo-50 text-indigo-900 text-[10px] font-bold px-2 py-0.5 rounded-full border border-indigo-400">
                                                            Pending Admin
                                                          </span>
                                                        )}
                                                        {isApproved && (
                                                          <span className="bg-emerald-50 text-emerald-900 text-[10px] font-bold px-2 py-0.5 rounded-full border border-emerald-400">
                                                            Approved
                                                          </span>
                                                        )}
                                                        {isRejected && (
                                                          <span className="bg-rose-50 text-rose-900 text-[10px] font-bold px-2 py-0.5 rounded-full border border-rose-400">
                                                            Rejected
                                                          </span>
                                                        )}
                                                      </td>
                                                      <td className="p-2 text-center">
                                                        <div className="flex items-center justify-center space-x-1">
                                                          <button
                                                            type="button"
                                                            onClick={() => setPreviewVoucher(v)}
                                                            className="p-1 text-slate-600 hover:text-slate-950 hover:bg-slate-100 rounded transition-colors cursor-pointer"
                                                            title="View / Print Voucher Slip"
                                                          >
                                                            <Printer className="w-3.5 h-3.5" />
                                                          </button>
                                                          {canSingleApprove && (
                                                            <button
                                                              type="button"
                                                              onClick={() => handleApproveSingle(v)}
                                                              className="px-2 py-0.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-[10px] font-black transition-colors cursor-pointer"
                                                            >
                                                              {isPendingIncharge ? 'IC Approve' : 'Approve'}
                                                            </button>
                                                          )}
                                                          {!isApproved && !isRejected && (isUserInCharge || isAdmin || isSuperAdmin) && (
                                                            <button
                                                              type="button"
                                                              onClick={() => handleRejectSingle(v)}
                                                              className="px-2 py-0.5 bg-rose-600 hover:bg-rose-700 text-white rounded text-[10px] font-bold transition-colors cursor-pointer"
                                                              title="Reject Voucher"
                                                            >
                                                              Reject
                                                            </button>
                                                          )}
                                                        </div>
                                                      </td>
                                                    </tr>
                                                  );
                                                })}
                                              </tbody>
                                            </table>
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {activeSubTab === 'list' && initialMode !== 'approval' && (
        <div className="space-y-4">
          {/* Summary Metric KPI Cards */}
          <div className={`grid grid-cols-2 ${isAdminUser ? 'sm:grid-cols-4' : 'sm:grid-cols-5'} gap-3`}>
            <div className="bg-white p-3 rounded-xl border-2 border-slate-300 shadow-2xs">
              <span className="text-[10px] font-bold text-slate-600 uppercase">Total Vouchers</span>
              <div className="text-lg font-black font-mono text-slate-900">{summaryTotals.totalVouchers}</div>
              <span className="text-[10px] text-slate-500">Across {userRollups.length} users</span>
            </div>
            {!isAdminUser && (
              <div className="bg-white p-3 rounded-xl border-2 border-amber-300 shadow-2xs">
                <span className="text-[10px] font-bold text-amber-800 uppercase">Pending In-Charge</span>
                <div className="text-lg font-black font-mono text-amber-700">{summaryTotals.pendingInCharge}</div>
                <span className="text-[10px] text-slate-500">Awaiting In-Charge review</span>
              </div>
            )}
            <div className="bg-white p-3 rounded-xl border-2 border-indigo-300 shadow-2xs">
              <span className="text-[10px] font-bold text-indigo-800 uppercase">Pending Admin</span>
              <div className="text-lg font-black font-mono text-indigo-700">{summaryTotals.pendingAdmin}</div>
              <span className="text-[10px] text-slate-500">Ready for Admin approval</span>
            </div>
            <div className="bg-white p-3 rounded-xl border-2 border-emerald-300 shadow-2xs">
              <span className="text-[10px] font-bold text-emerald-800 uppercase">Approved</span>
              <div className="text-lg font-black font-mono text-emerald-700">{summaryTotals.approved}</div>
              <span className="text-[10px] text-slate-500">Approved &amp; booked</span>
            </div>
            <div className="bg-white p-3 rounded-xl border-2 border-slate-400 shadow-2xs">
              <span className="text-[10px] font-bold text-slate-700 uppercase">Grand Total Amount</span>
              <div className="text-lg font-black font-mono text-slate-950">৳{summaryTotals.totalAmount.toLocaleString('en-IN')}</div>
              <span className="text-[10px] text-slate-500">Total conveyance bills</span>
            </div>
          </div>

          {/* Filter Toolbar */}
          <div className="bg-white text-slate-900 p-2.5 px-3.5 rounded-xl shadow-xs border-2 border-slate-300 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center space-x-2 flex-wrap gap-y-2">
              <div className="flex items-center space-x-1.5 bg-slate-50 px-2.5 py-1 h-[34px] rounded-lg border border-slate-300">
                <span className="text-[11px] font-bold text-slate-700">From:</span>
                <DateInputWithPicker
                  value={filterStartDate}
                  valueFormat="iso"
                  theme="light"
                  onChange={(val) => setFilterStartDate(val)}
                  className="w-[108px]"
                  inputClassName="text-xs py-0.5 px-1.5 bg-white text-slate-900 border border-slate-300"
                  title="Pick From Date (dd.mm.yy)"
                />
                <span className="text-[11px] font-bold text-slate-700">To:</span>
                <DateInputWithPicker
                  value={filterEndDate}
                  valueFormat="iso"
                  theme="light"
                  onChange={(val) => setFilterEndDate(val)}
                  className="w-[108px]"
                  inputClassName="text-xs py-0.5 px-1.5 bg-white text-slate-900 border border-slate-300"
                  title="Pick To Date (dd.mm.yy)"
                />
              </div>

              {isSuperAdmin && (
                <div className="flex items-center space-x-1.5 bg-slate-50 px-2.5 py-1 h-[34px] rounded-lg border border-slate-300">
                  <span className="text-[11px] font-bold text-slate-700 whitespace-nowrap">Branch:</span>
                  <select
                    value={filterBranchId}
                    onChange={(e) => setFilterBranchId(e.target.value)}
                    className="bg-white text-slate-900 text-xs font-bold focus:outline-none cursor-pointer"
                  >
                    <option value="ALL">All Sales Centers</option>
                    {effectiveBranches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="flex items-center space-x-1.5 bg-slate-50 px-2.5 py-1 h-[34px] rounded-lg border border-slate-300">
                <span className="text-[11px] font-bold text-slate-700 whitespace-nowrap">Status:</span>
                <select
                  value={filterStatus}
                  onChange={(e) => setFilterStatus(e.target.value)}
                  className="bg-white text-slate-900 text-xs font-bold focus:outline-none cursor-pointer"
                >
                  <option value="ALL">All Statuses</option>
                  {!isAdminUser && <option value="pending_incharge">Pending In-Charge</option>}
                  <option value="pending_admin">Pending Admin</option>
                  <option value="approved">Approved</option>
                  <option value="rejected">Rejected</option>
                </select>
              </div>

              <div className="relative min-w-[170px]">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  placeholder="Search user, route..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-8 pr-7 py-1.5 h-[34px] bg-white text-slate-900 placeholder:text-slate-400 rounded-lg border border-slate-300 text-xs font-medium focus:outline-none focus:ring-1 focus:ring-slate-500"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-900 p-0.5 text-xs font-bold cursor-pointer"
                  >
                    ✕
                  </button>
                )}
              </div>
            </div>

            <div className="flex items-center space-x-2">
              {(filterStartDate || filterEndDate || filterBranchId !== 'ALL' || filterStatus !== 'ALL' || searchQuery) && (
                <button
                  type="button"
                  onClick={() => {
                    setFilterStartDate('');
                    setFilterEndDate('');
                    setFilterBranchId('ALL');
                    setFilterStatus('ALL');
                    setSearchQuery('');
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 h-[34px] bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-300 rounded-lg text-xs font-bold transition-colors cursor-pointer shrink-0"
                >
                  <span>Reset</span>
                </button>
              )}
            </div>
          </div>

          {/* Level 1: User Rollup Directory with One-Click Total Approve & Date Drill-Down */}
          <div className="bg-white rounded-xl overflow-hidden text-slate-900 border-2 border-slate-400 shadow-sm">
            <div className="bg-slate-100 px-4 py-2.5 border-b-2 border-slate-400 flex items-center justify-between flex-wrap gap-2">
              <span className="text-xs font-black text-slate-900 uppercase tracking-wider">
                User-Wise Conveyance Summary &amp; Total Day Amounts ({userRollups.length} Users)
              </span>
              <span className="text-xs text-slate-600 font-semibold">
                Click user to expand date-wise list · Single approve or total approve in one click
              </span>
            </div>

            {userRollups.length === 0 ? (
              <div className="p-8 text-center text-slate-600 text-xs bg-white">
                <Car className="w-8 h-8 text-slate-400 mx-auto mb-2" />
                <p className="font-bold text-sm text-slate-900">No conveyance records found</p>
                <p className="text-xs text-slate-500 mt-0.5">
                  Click "Create Voucher" above to submit a new daily conveyance bill.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-300 bg-white">
                {userRollups.map((userRow, uIdx) => {
                  const isExpanded = expandedUserIds.has(userRow.userId);
                  const hasPendingInCharge = userRow.pendingInChargeCount > 0;
                  const hasPendingAdmin = userRow.pendingAdminCount > 0;
                  const canTotalApprove =
                    (hasPendingInCharge && isUserInCharge) ||
                    (hasPendingAdmin && isAdminUser);

                  return (
                    <div key={userRow.userId} className="transition-colors bg-white">
                      {/* USER ROLLUP ROW (Level 1) */}
                      <div className="p-3.5 hover:bg-slate-50 flex flex-col md:flex-row items-start md:items-center justify-between gap-3 bg-white">
                        <div
                          onClick={() => toggleUserExpanded(userRow.userId)}
                          className="flex items-center space-x-3 cursor-pointer select-none flex-1"
                        >
                          <button
                            type="button"
                            className="p-1 rounded text-slate-600 hover:text-slate-900 transition-transform"
                          >
                            {isExpanded ? (
                              <ChevronDown className="w-4 h-4 text-slate-800" />
                            ) : (
                              <ChevronRight className="w-4 h-4" />
                            )}
                          </button>
                          <div>
                            <div className="flex items-center space-x-2 flex-wrap">
                              <span className="font-black text-sm text-slate-900 hover:text-slate-950 transition-colors">
                                {userRow.userName}
                              </span>
                              {userRow.userCode && (
                                <span className="font-mono text-[10px] bg-slate-100 text-slate-800 border border-slate-300 px-1.5 py-0.5 rounded font-bold">
                                  {userRow.userCode}
                                </span>
                              )}
                              {userRow.designation && (
                                <span className="text-[10px] bg-indigo-50 text-indigo-800 border border-indigo-200 px-1.5 py-0.5 rounded font-bold">
                                  {userRow.designation}
                                </span>
                              )}
                              <span className="text-[11px] text-slate-600 font-medium">
                                · {userRow.branchName}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500 font-medium mt-0.5">
                              {userRow.totalDays} Total Days / Trips Recorded
                            </div>
                          </div>
                        </div>

                        {/* Breakdown Figures */}
                        <div className="flex items-center space-x-3 sm:space-x-4 text-xs font-mono flex-wrap">
                          <div className="text-right">
                            <span className="text-[10px] text-slate-500 uppercase block font-sans">Travel Fare</span>
                            <span className="font-bold text-slate-900">৳{userRow.totalTravelFare.toLocaleString('en-IN')}</span>
                          </div>
                          <div className="text-right">
                            <span className="text-[10px] text-amber-700 uppercase block font-sans font-bold">Breakfast</span>
                            <span className="font-bold text-amber-800">৳{userRow.totalBreakfast.toLocaleString('en-IN')}</span>
                          </div>
                          <div className="text-right">
                            <span className="text-[10px] text-emerald-700 uppercase block font-sans font-bold">Lunch</span>
                            <span className="font-bold text-emerald-800">৳{userRow.totalLunch.toLocaleString('en-IN')}</span>
                          </div>
                          <div className="text-right">
                            <span className="text-[10px] text-indigo-700 uppercase block font-sans font-bold">Dinner</span>
                            <span className="font-bold text-indigo-800">৳{userRow.totalDinner.toLocaleString('en-IN')}</span>
                          </div>
                          {userRow.totalHotelBill > 0 && (
                            <div className="text-right">
                              <span className="text-[10px] text-slate-500 uppercase block font-sans">Hotel Bill</span>
                              <span className="font-bold text-purple-800">৳{userRow.totalHotelBill.toLocaleString('en-IN')}</span>
                            </div>
                          )}
                          <div className="text-right pl-2 border-l border-slate-300">
                            <span className="text-[10px] text-slate-500 uppercase block font-sans">Total Day Total</span>
                            <span className="font-black text-base text-emerald-800">৳{userRow.grandTotal.toLocaleString('en-IN')}</span>
                          </div>
                        </div>

                        {/* Action Buttons: Expand & One-Click Total Approve */}
                        <div className="flex items-center space-x-2">
                          {/* Pending Badges */}
                          {hasPendingInCharge && (
                            <span className="bg-amber-50 text-amber-900 text-[10px] font-black px-2 py-0.5 rounded-full border border-amber-400">
                              {userRow.pendingInChargeCount} Pending IC
                            </span>
                          )}
                          {hasPendingAdmin && (
                            <span className="bg-indigo-50 text-indigo-900 text-[10px] font-black px-2 py-0.5 rounded-full border border-indigo-400">
                              {userRow.pendingAdminCount} Pending Admin
                            </span>
                          )}
                          {!hasPendingInCharge && !hasPendingAdmin && (
                            <span className="bg-emerald-50 text-emerald-900 text-[10px] font-black px-2 py-0.5 rounded-full border border-emerald-400 flex items-center space-x-1">
                              <CheckCircle2 className="w-3 h-3 text-emerald-700" />
                              <span>All Approved</span>
                            </span>
                          )}

                          {/* ONE-CLICK TOTAL APPROVE BUTTON */}
                          {canTotalApprove && (
                            <button
                              type="button"
                              onClick={() => handleApproveAllForUser(userRow.userId, userRow.userName)}
                              className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-black shadow-xs transition-colors cursor-pointer flex items-center space-x-1"
                              title={`One-click total approve all pending vouchers for ${userRow.userName}`}
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Approve All</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => toggleUserExpanded(userRow.userId)}
                            className="px-2.5 py-1.5 bg-white hover:bg-slate-100 text-slate-800 border border-slate-400 rounded-lg text-xs font-bold transition-colors cursor-pointer"
                          >
                            {isExpanded ? 'Hide Dates' : 'View Dates'}
                          </button>
                        </div>
                      </div>

                      {/* LEVEL 2: DATE-WISE LIST FOR EXPANDED USER */}
                      {isExpanded && (
                        <div className="bg-slate-50 p-3 sm:p-4 border-t border-slate-300">
                          <div className="bg-white rounded-lg border border-slate-400 overflow-hidden shadow-2xs overflow-x-auto">
                            <table className="w-full text-left text-xs border-collapse">
                              <thead>
                                <tr className="bg-slate-100 text-slate-900 font-bold border-b-2 border-slate-800 uppercase text-[10px]">
                                  <th className="p-2.5 w-10 text-center">SL</th>
                                  <th className="p-2.5 w-24">Voucher Date</th>
                                  <th className="p-2.5 min-w-[180px]">Route (From → To)</th>
                                  <th className="p-2.5 w-20">Mode</th>
                                  <th className="p-2.5 w-24 text-right">Travel Fare</th>
                                  <th className="p-2.5 w-20 text-right text-amber-800">Breakfast</th>
                                  <th className="p-2.5 w-20 text-right text-emerald-800">Lunch</th>
                                  <th className="p-2.5 w-20 text-right text-indigo-800">Dinner</th>
                                  <th className="p-2.5 w-20 text-right">Hotel</th>
                                  <th className="p-2.5 w-24 text-right font-black text-slate-950">Total Day Amt</th>
                                  <th className="p-2.5 w-32 text-center">Status</th>
                                  <th className="p-2.5 w-36 text-center">Actions</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-300 text-slate-800 bg-white">
                                {userRow.vouchers.map((v, vIdx) => {
                                  const isPendingIncharge = v.status === 'pending_incharge';
                                  const isPendingAdmin = v.status === 'pending_admin';
                                  const isApproved = v.status === 'approved';
                                  const isRejected = v.status === 'rejected';
                                  const vMeal = resolveVoucherMealBreakdown(v);

                                  const canSingleApprove =
                                    (isPendingIncharge && isUserInCharge) ||
                                    (isPendingAdmin && isAdminUser);

                                  return (
                                    <tr key={v.id} className="hover:bg-slate-50 transition-colors">
                                      <td className="p-2.5 text-center font-mono text-slate-600">
                                        {vIdx + 1}
                                      </td>

                                      {/* Click date to view slip */}
                                      <td className="p-2.5 font-bold">
                                        <button
                                          type="button"
                                          onClick={() => setPreviewVoucher(v)}
                                          className="text-blue-700 hover:text-blue-900 hover:underline cursor-pointer font-bold font-mono text-xs flex items-center space-x-1"
                                          title="Click to view full voucher breakdown slip"
                                        >
                                          <span>{v.date}</span>
                                        </button>
                                      </td>

                                      <td className="p-2.5 text-slate-700">
                                        <div className="flex items-center space-x-1 text-xs">
                                          <span className="font-medium">{v.fromLocation || 'Start'}</span>
                                          <ArrowRight className="w-3 h-3 text-slate-400 flex-shrink-0" />
                                          <span className="font-semibold text-slate-900">{v.toLocation || 'End'}</span>
                                        </div>
                                      </td>

                                      <td className="p-2.5 text-slate-700 font-medium">
                                        {v.transportMode || 'Bus'}
                                      </td>

                                      <td className="p-2.5 text-right font-mono font-bold text-slate-900">
                                        ৳{(v.conveyanceAmount || 0).toLocaleString('en-IN')}
                                      </td>

                                      <td className="p-2.5 text-right font-mono font-bold text-amber-800">
                                        {vMeal.breakfast > 0 ? `৳${vMeal.breakfast.toLocaleString('en-IN')}` : '-'}
                                      </td>

                                      <td className="p-2.5 text-right font-mono font-bold text-emerald-800">
                                        {vMeal.lunch > 0 ? `৳${vMeal.lunch.toLocaleString('en-IN')}` : '-'}
                                      </td>

                                      <td className="p-2.5 text-right font-mono font-bold text-indigo-800">
                                        {vMeal.dinner > 0 ? `৳${vMeal.dinner.toLocaleString('en-IN')}` : '-'}
                                      </td>

                                      <td className="p-2.5 text-right font-mono font-bold text-purple-800">
                                        {v.hasHotelBill ? `৳${(v.hotelAmount || 0).toLocaleString('en-IN')}` : '-'}
                                      </td>

                                      {/* Click amount to view slip */}
                                      <td className="p-2.5 text-right font-mono font-black text-slate-950">
                                        <button
                                          type="button"
                                          onClick={() => setPreviewVoucher(v)}
                                          className="text-emerald-800 hover:text-emerald-950 hover:underline cursor-pointer font-black font-mono text-xs"
                                          title="Click to view full voucher slip"
                                        >
                                          ৳{(v.totalAmount || 0).toLocaleString('en-IN')}
                                        </button>
                                      </td>

                                      <td className="p-2.5 text-center">
                                        {isPendingIncharge && (
                                          <span className="bg-amber-50 text-amber-900 text-[10px] font-bold px-2 py-0.5 rounded-full border border-amber-400">
                                            Pending In-Charge
                                          </span>
                                        )}
                                        {isPendingAdmin && (
                                          <span className="bg-indigo-50 text-indigo-900 text-[10px] font-bold px-2 py-0.5 rounded-full border border-indigo-400">
                                            Pending Admin
                                          </span>
                                        )}
                                        {isApproved && (
                                          <span className="bg-emerald-50 text-emerald-900 text-[10px] font-bold px-2 py-0.5 rounded-full border border-emerald-400">
                                            Approved
                                          </span>
                                        )}
                                        {isRejected && (
                                          <span className="bg-rose-50 text-rose-900 text-[10px] font-bold px-2 py-0.5 rounded-full border border-rose-400">
                                            Rejected
                                          </span>
                                        )}
                                      </td>

                                      {/* Actions: View Slip, Single Approve, Reject, Edit, Delete */}
                                      <td className="p-2.5 text-center">
                                        <div className="flex items-center justify-center space-x-1">
                                          <button
                                            type="button"
                                            onClick={() => setPreviewVoucher(v)}
                                            className="p-1 text-slate-600 hover:text-slate-950 hover:bg-slate-100 rounded transition-colors cursor-pointer"
                                            title="View / Print Voucher Slip"
                                          >
                                            <Printer className="w-3.5 h-3.5" />
                                          </button>

                                          {/* Single Approve Button */}
                                          {canSingleApprove && (
                                            <button
                                              type="button"
                                              onClick={() => handleApproveSingle(v)}
                                              className="px-2 py-0.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-[10px] font-black transition-colors cursor-pointer"
                                              title={
                                                isPendingIncharge
                                                  ? 'Approve as In-Charge (Forward to Admin)'
                                                  : 'Final Admin Approval'
                                              }
                                            >
                                              {isPendingIncharge ? 'IC Approve' : 'Approve'}
                                            </button>
                                          )}

                                          {/* Reject Button */}
                                          {!isApproved && !isRejected && (isUserInCharge || isAdmin || isSuperAdmin) && (
                                            <button
                                              type="button"
                                              onClick={() => handleRejectSingle(v)}
                                              className="p-1 text-slate-500 hover:text-rose-700 rounded transition-colors cursor-pointer"
                                              title="Reject Voucher"
                                            >
                                              <XCircle className="w-3.5 h-3.5" />
                                            </button>
                                          )}

                                          {!isApproved && (
                                            <button
                                              type="button"
                                              onClick={() => handleEditVoucher(v)}
                                              className="p-1 text-slate-500 hover:text-amber-700 rounded transition-colors cursor-pointer"
                                              title="Edit Voucher"
                                            >
                                              <FileText className="w-3.5 h-3.5" />
                                            </button>
                                          )}

                                          {!isApproved && (
                                            <button
                                              type="button"
                                              onClick={() => handleDeleteVoucher(v)}
                                              className="p-1 text-slate-500 hover:text-rose-700 rounded transition-colors cursor-pointer"
                                              title="Delete Voucher"
                                            >
                                              <Trash2 className="w-3.5 h-3.5" />
                                            </button>
                                          )}
                                        </div>
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* LEVEL 3: MODAL PREVIEW & PRINT OFFICIAL CONVEYANCE VOUCHER SLIP */}
      {previewVoucher && (
        <div className="print-preview-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-[#030d14]/80 p-3 sm:p-5 backdrop-blur-sm animate-in fade-in duration-200 print:p-0 print:bg-white">
          <div className="print-preview-modal-dialog bg-[#091e2c]/95 backdrop-blur-2xl rounded-2xl max-w-2xl w-full p-5 sm:p-6 shadow-[0_24px_64px_rgba(0,0,0,0.65)] border border-cyan-400/35 max-h-[92vh] overflow-y-auto print:bg-white print:border-none print:shadow-none print:p-0 print:max-w-full print:max-h-none print:overflow-visible">
            {/* Header Toolbar */}
            <div className="flex items-center justify-between pb-3 border-b border-cyan-500/25 no-print">
              <div className="flex items-center space-x-2">
                <FileText className="w-5 h-5 text-cyan-400" />
                <h3 className="text-sm font-black text-white">
                  Conveyance Voucher Slip ({previewVoucher.voucherNo || previewVoucher.id})
                </h3>
              </div>
              <div className="flex items-center space-x-2">
                {((previewVoucher.status === 'pending_incharge' && (isUserInCharge || isSuperAdmin)) ||
                  (previewVoucher.status === 'pending_admin' && (isAdmin || isSuperAdmin))) && (
                  <button
                    type="button"
                    onClick={() => handleApproveSingle(previewVoucher)}
                    className="px-3.5 py-1.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-xl text-xs font-black shadow-md cursor-pointer flex items-center space-x-1"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>{previewVoucher.status === 'pending_incharge' ? 'IC Approve' : 'Admin Approve'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-3 py-1.5 bg-cyan-400 hover:bg-cyan-300 text-slate-950 rounded-xl text-xs font-black shadow-2xs cursor-pointer flex items-center space-x-1"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print Slip</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewVoucher(null)}
                  className="p-1.5 text-slate-300 hover:text-white rounded-lg cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Official Slip Content */}
            <div className="print-paper-sheet mt-4 p-5 border-2 border-slate-800 rounded-xl bg-white text-slate-900 font-sans space-y-4 print:mt-0 print:border print:border-black print:rounded-none">
              <div className="text-center pb-3 border-b border-slate-300">
                <h2 className="text-lg font-black uppercase tracking-wider text-slate-950">
                  Poly Cable Industries Limited
                </h2>
                <p className="text-xs font-bold text-slate-600 uppercase tracking-widest mt-0.5">
                  Official Daily Conveyance &amp; Tour Voucher Slip
                </p>
                <div className="flex justify-between items-center text-[11px] font-bold text-slate-700 mt-2">
                  <span>Vr. No: {previewVoucher.voucherNo || previewVoucher.id}</span>
                  <span>Date: {previewVoucher.date}</span>
                </div>
              </div>

              {/* Employee & Branch Details */}
              <div className="grid grid-cols-2 gap-2 text-xs bg-slate-50 p-2.5 rounded-lg border border-slate-200">
                <div>
                  <span className="text-[10px] font-bold text-slate-500 uppercase block">Employee Name &amp; Designation:</span>
                  <span className="font-bold text-slate-900">{previewVoucher.salespersonName}</span>
                  {previewVoucher.salesmanCode && (
                    <span className="text-slate-500 font-mono text-[11px]"> ({previewVoucher.salesmanCode})</span>
                  )}
                  <span className="block text-[11px] font-semibold text-indigo-800">
                    {resolveVoucherMealBreakdown(previewVoucher).designationLabel}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-bold text-slate-500 uppercase block">Sales Center:</span>
                  <span className="font-bold text-slate-900">{previewVoucher.branchName || 'Sales Center'}</span>
                </div>
              </div>

              {/* Legs Table */}
              <table className="w-full text-left text-xs border-collapse border border-slate-300">
                <thead>
                  <tr className="bg-slate-100 text-slate-800 font-bold border-b border-slate-300 uppercase text-[10px]">
                    <th className="border border-slate-300 p-2 text-center w-8">SL</th>
                    <th className="border border-slate-300 p-2">From Location</th>
                    <th className="border border-slate-300 p-2">To Destination</th>
                    <th className="border border-slate-300 p-2 w-24">By</th>
                    <th className="border border-slate-300 p-2 text-right w-24">Fare (Tk)</th>
                  </tr>
                </thead>
                <tbody>
                  {(previewVoucher.journeyRows && previewVoucher.journeyRows.length > 0
                    ? previewVoucher.journeyRows
                    : [
                        {
                          from: previewVoucher.fromLocation,
                          to: previewVoucher.toLocation,
                          by: previewVoucher.transportMode,
                          taka: previewVoucher.conveyanceAmount
                        }
                      ]
                  ).map((leg, lIdx) => (
                    <tr key={lIdx} className="border-b border-slate-200">
                      <td className="border border-slate-300 p-2 text-center font-mono">{lIdx + 1}</td>
                      <td className="border border-slate-300 p-2 font-medium">{leg.from || '-'}</td>
                      <td className="border border-slate-300 p-2 font-medium">{leg.to || '-'}</td>
                      <td className="border border-slate-300 p-2">{leg.by || 'Bus'}</td>
                      <td className="border border-slate-300 p-2 text-right font-mono font-bold">
                        ৳{(Number(leg.taka) || 0).toLocaleString('en-IN')}
                      </td>
                    </tr>
                  ))}
                  {/* Daily Allowance Breakdown (Breakfast, Lunch, Dinner) */}
                  {(() => {
                    const pMeal = resolveVoucherMealBreakdown(previewVoucher);
                    return (
                      <>
                        {pMeal.breakfast > 0 && (
                          <tr className="border-b border-slate-200 bg-amber-50/40 font-semibold">
                            <td colSpan={4} className="border border-slate-300 p-2 text-right text-amber-950">
                              Breakfast Allowance ({pMeal.designationLabel}):
                            </td>
                            <td className="border border-slate-300 p-2 text-right font-mono font-bold text-amber-900">
                              ৳{pMeal.breakfast.toLocaleString('en-IN')}
                            </td>
                          </tr>
                        )}
                        {pMeal.lunch > 0 && (
                          <tr className="border-b border-slate-200 bg-emerald-50/40 font-semibold">
                            <td colSpan={4} className="border border-slate-300 p-2 text-right text-emerald-950">
                              Lunch Allowance ({pMeal.designationLabel}):
                            </td>
                            <td className="border border-slate-300 p-2 text-right font-mono font-bold text-emerald-900">
                              ৳{pMeal.lunch.toLocaleString('en-IN')}
                            </td>
                          </tr>
                        )}
                        {pMeal.dinner > 0 && (
                          <tr className="border-b border-slate-200 bg-indigo-50/40 font-semibold">
                            <td colSpan={4} className="border border-slate-300 p-2 text-right text-indigo-950">
                              Dinner Allowance ({pMeal.designationLabel}):
                            </td>
                            <td className="border border-slate-300 p-2 text-right font-mono font-bold text-indigo-900">
                              ৳{pMeal.dinner.toLocaleString('en-IN')}
                            </td>
                          </tr>
                        )}
                        {Number(previewVoucher.dailyAllowanceAmount) > 0 &&
                          pMeal.breakfast === 0 &&
                          pMeal.lunch === 0 &&
                          pMeal.dinner === 0 && (
                            <tr className="border-b border-slate-300 bg-amber-50/40 font-semibold">
                              <td colSpan={4} className="border border-slate-300 p-2 text-right text-amber-950">
                                Daily Allowance ({previewVoucher.dailyAllowanceType || 'Food'}):
                              </td>
                              <td className="border border-slate-300 p-2 text-right font-mono font-bold text-amber-900">
                                ৳{Number(previewVoucher.dailyAllowanceAmount).toLocaleString('en-IN')}
                              </td>
                            </tr>
                          )}
                      </>
                    );
                  })()}
                  {/* Hotel Bill Row */}
                  {previewVoucher.hasHotelBill && Number(previewVoucher.hotelAmount) > 0 && (
                    <tr className="border-b border-slate-300 bg-purple-50/40 font-semibold">
                      <td colSpan={4} className="border border-slate-300 p-2 text-right text-purple-950">
                        Hotel Bill {previewVoucher.hotelName ? `(${previewVoucher.hotelName})` : ''}:
                      </td>
                      <td className="border border-slate-300 p-2 text-right font-mono font-bold text-purple-900">
                        ৳{Number(previewVoucher.hotelAmount).toLocaleString('en-IN')}
                      </td>
                    </tr>
                  )}
                  {/* Total Row */}
                  <tr className="bg-slate-100 font-black text-slate-950">
                    <td colSpan={4} className="border border-slate-300 p-2 text-right uppercase">
                      Total Conveyance Amount:
                    </td>
                    <td className="border border-slate-300 p-2 text-right font-mono text-sm text-emerald-800">
                      ৳{Number(previewVoucher.totalAmount).toLocaleString('en-IN')}
                    </td>
                  </tr>
                </tbody>
              </table>

              {/* In Words */}
              <div className="text-xs bg-slate-50 p-2 rounded border border-slate-200">
                <span className="font-bold text-slate-600">In Words: </span>
                <span className="font-extrabold text-slate-900">
                  {convertToTakaWords(previewVoucher.totalAmount)}
                </span>
              </div>

              {/* Status & Approvals */}
              <div className="text-[11px] text-slate-600 space-y-1 pt-1">
                <div>
                  <span className="font-bold">Status: </span>
                  <span className="uppercase font-extrabold">
                    {previewVoucher.status.replace('_', ' ')}
                  </span>
                </div>
                {previewVoucher.inChargeApprovedBy && (
                  <div>
                    <span className="font-bold">In-Charge Sign: </span>
                    <span>{previewVoucher.inChargeApprovedBy} at {previewVoucher.inChargeApprovedAt?.slice(0, 10)}</span>
                  </div>
                )}
                {previewVoucher.adminApprovedBy && (
                  <div>
                    <span className="font-bold">Approved By: </span>
                    <span>{previewVoucher.adminApprovedBy} at {previewVoucher.adminApprovedAt?.slice(0, 10)}</span>
                  </div>
                )}
              </div>

              {/* Signatures */}
              <div className="pt-8 flex justify-between items-end text-xs text-slate-700 font-bold">
                <div className="text-center">
                  <div className="w-32 border-t border-slate-600 pt-1">Employee Sign</div>
                </div>
                <div className="text-center">
                  <div className="w-32 border-t border-slate-600 pt-1">Sales Center In-Charge</div>
                </div>
                <div className="text-center">
                  <div className="w-32 border-t border-slate-600 pt-1">Approved By</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Rejection Reason Modal */}
      {rejectModalTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="bg-[#0c2333] border border-rose-500/40 rounded-2xl p-6 max-w-md w-full shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-slate-700">
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <AlertCircle className="w-5 h-5 text-rose-400" />
                <span>Reject Conveyance Voucher(s)</span>
              </h3>
              <button
                type="button"
                onClick={() => setRejectModalTarget(null)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-300">
              Rejecting {rejectModalTarget.vouchers.length} voucher(s) for{' '}
              <span className="font-bold text-white">{rejectModalTarget.title}</span>.
            </p>
            <div>
              <label className="text-xs font-bold text-slate-300 block mb-1">Reason for Rejection:</label>
              <textarea
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Enter explanation for rejection..."
                rows={3}
                className="w-full p-2 bg-[#071622] border border-slate-700 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-rose-500/50"
              />
            </div>
            <div className="flex items-center justify-end space-x-2 pt-2">
              <button
                type="button"
                onClick={() => setRejectModalTarget(null)}
                className="px-4 py-2 text-xs font-bold text-slate-300 bg-slate-800 hover:bg-slate-700 rounded-xl cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmReject}
                className="px-4 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-500 rounded-xl cursor-pointer shadow-md"
              >
                Confirm Rejection
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
