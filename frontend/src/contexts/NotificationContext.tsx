import React, { createContext, useContext } from "react";
import { useNotifications } from "../hook/useNotifications";
import { useAuth } from "./AuthContext";

const NotificationContext = createContext<ReturnType<typeof useNotifications> | null>(null);

// Above the layouts, because each one draws its own sidebar: the count then survives moving between them.
export const NotificationProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const { user } = useAuth();
    const value = useNotifications(Boolean(user) && !user?.must_change_password);

    return <NotificationContext.Provider value={value}>{children}</NotificationContext.Provider>;
};

export const useNotificationContext = () => {
    const context = useContext(NotificationContext);
    if (!context) throw new Error("useNotificationContext must be used within a NotificationProvider");
    return context;
};
